//! Native UCI engine process management.
//!
//! Each engine runs as one child process. A dedicated reader thread parses its
//! output and pushes throttled analysis events to the frontend. A new analysis
//! request on a busy engine stops the running search and discards its remaining
//! output (tracked by counting outstanding `bestmove` replies), so the UI never
//! shows stale lines and no duplicate processes are created.

use crate::uci::{parse_info, parse_option, PvLine, UciOption};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::sync::Arc;
use std::time::{Duration, Instant};
/// Receives engine events; the app forwards them to the webview, tests collect them.
pub type EventSink = Arc<dyn Fn(EngineEvent) + Send + Sync>;

#[derive(Debug, Clone)]
pub enum EngineEvent {
    Analysis(AnalysisEvent),
    Status(StatusEvent),
}

const EMIT_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineMeta {
    pub id: String,
    pub name: String,
    pub author: String,
    pub path: String,
    pub options: Vec<UciOption>,
    pub startup_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisEvent {
    pub engine: String,
    pub session: u64,
    pub lines: Vec<PvLine>,
    pub done: bool,
    pub bestmove: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusEvent {
    pub engine: String,
    pub status: String,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Limit {
    Infinite,
    Depth { value: u32 },
    Movetime { value: u64 },
    Nodes { value: u64 },
    /// Stop at whichever comes first. Depth alone can take minutes in decided
    /// positions (e.g. 196M nodes for depth 18 at −15), so batch jobs cap nodes too.
    DepthNodes { depth: u32, nodes: u64 },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeRequest {
    pub session: u64,
    pub fen: String,
    pub moves: Vec<String>,
    pub multipv: u32,
    pub chess960: bool,
    pub limit: Limit,
    /// Extra UCI options (Threads, Hash, SyzygyPath, ...). Only changed values are sent.
    #[serde(default)]
    pub options: Vec<(String, String)>,
}

struct Shared {
    session: u64,
    searching: bool,
    ignore_bestmoves: u32,
    multipv: u32,
    lines: BTreeMap<u32, PvLine>,
    last_emit: Instant,
    dirty: bool,
}

pub struct EngineProc {
    pub meta: EngineMeta,
    stdin: Mutex<ChildStdin>,
    child: Mutex<Child>,
    shared: Arc<Mutex<Shared>>,
    alive: Arc<AtomicBool>,
    quitting: Arc<AtomicBool>,
    applied: Mutex<HashMap<String, String>>,
    ctl: Mutex<Receiver<String>>,
}

impl EngineProc {
    fn write(&self, cmd: &str) -> Result<(), String> {
        let mut w = self.stdin.lock();
        w.write_all(cmd.as_bytes())
            .and_then(|_| w.write_all(b"\n"))
            .and_then(|_| w.flush())
            .map_err(|e| format!("engine write failed: {e}"))
    }

    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    fn has_option(&self, name: &str) -> bool {
        self.meta.options.iter().any(|o| o.name.eq_ignore_ascii_case(name))
    }

    fn set_option_if_changed(&self, name: &str, value: &str) -> Result<(), String> {
        if !self.has_option(name) {
            return Ok(());
        }
        let mut applied = self.applied.lock();
        if applied.get(name).map(|v| v == value).unwrap_or(false) {
            return Ok(());
        }
        let cmd = if value.is_empty() {
            format!("setoption name {name} value <empty>")
        } else {
            format!("setoption name {name} value {value}")
        };
        self.write(&cmd)?;
        applied.insert(name.to_string(), value.to_string());
        Ok(())
    }

    /// Block until the engine answers `isready`.
    fn sync(&self, timeout: Duration) -> Result<(), String> {
        self.write("isready")?;
        let rx = self.ctl.lock();
        let deadline = Instant::now() + timeout;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(left) {
                Ok(l) if l == "readyok" => return Ok(()),
                Ok(_) => continue,
                Err(_) => return Err("engine did not answer isready".into()),
            }
        }
    }

    pub fn analyze(&self, req: &AnalyzeRequest) -> Result<(), String> {
        let mut st = self.shared.lock();
        if st.searching {
            self.write("stop")?;
            st.ignore_bestmoves += 1;
        }
        st.session = req.session;
        st.lines.clear();
        st.dirty = false;
        st.multipv = req.multipv.max(1);
        for (k, v) in &req.options {
            self.set_option_if_changed(k, v)?;
        }
        self.set_option_if_changed("UCI_Chess960", if req.chess960 { "true" } else { "false" })?;
        self.set_option_if_changed("MultiPV", &st.multipv.to_string())?;
        let mut pos = format!("position fen {}", req.fen);
        if !req.moves.is_empty() {
            pos.push_str(" moves ");
            pos.push_str(&req.moves.join(" "));
        }
        self.write(&pos)?;
        let go = match req.limit {
            Limit::Infinite => "go infinite".to_string(),
            Limit::Depth { value } => format!("go depth {value}"),
            Limit::Movetime { value } => format!("go movetime {value}"),
            Limit::Nodes { value } => format!("go nodes {value}"),
            Limit::DepthNodes { depth, nodes } => format!("go depth {depth} nodes {nodes}"),
        };
        self.write(&go)?;
        st.searching = true;
        Ok(())
    }

    pub fn stop(&self) -> Result<(), String> {
        let st = self.shared.lock();
        if st.searching {
            self.write("stop")?;
        }
        Ok(())
    }

    pub fn new_game(&self) -> Result<(), String> {
        let mut st = self.shared.lock();
        if st.searching {
            self.write("stop")?;
            st.ignore_bestmoves += 1;
            st.searching = false;
        }
        drop(st);
        self.write("ucinewgame")?;
        self.sync(Duration::from_secs(10))
    }

    pub fn quit(&self) {
        self.quitting.store(true, Ordering::SeqCst);
        let _ = self.write("quit");
        let mut child = self.child.lock();
        let deadline = Instant::now() + Duration::from_millis(800);
        while Instant::now() < deadline {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn emit_lines(sink: &EventSink, id: &str, st: &mut Shared, done: bool, bestmove: Option<String>) {
    let lines: Vec<PvLine> = st.lines.values().filter(|l| l.multipv <= st.multipv).cloned().collect();
    st.last_emit = Instant::now();
    st.dirty = false;
    sink(EngineEvent::Analysis(AnalysisEvent { engine: id.to_string(), session: st.session, lines, done, bestmove }));
}

/// Windows 11 applies EcoQoS ("efficiency mode") to processes of windows that are not in the
/// foreground, which on hybrid CPUs parks a search on the efficiency cores at low clocks.
/// Measured on an i7-13620H: ~0.8 Mn/s throttled vs ~6.6 Mn/s unthrottled. Opt the engine out.
#[cfg(windows)]
pub(crate) fn disable_power_throttling(child: &std::process::Child) {
    use std::os::windows::io::AsRawHandle;
    #[repr(C)]
    struct PowerThrottlingState {
        version: u32,
        control_mask: u32,
        state_mask: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn SetProcessInformation(process: *mut std::ffi::c_void, class: i32, info: *const std::ffi::c_void, size: u32) -> i32;
    }
    const PROCESS_POWER_THROTTLING: i32 = 4; // ProcessPowerThrottling
    const EXECUTION_SPEED: u32 = 0x1;
    const IGNORE_TIMER_RESOLUTION: u32 = 0x4;
    let state = PowerThrottlingState { version: 1, control_mask: EXECUTION_SPEED | IGNORE_TIMER_RESOLUTION, state_mask: 0 };
    // Best effort: older Windows versions reject the class, which is harmless.
    unsafe {
        SetProcessInformation(
            child.as_raw_handle() as *mut _,
            PROCESS_POWER_THROTTLING,
            &state as *const _ as *const _,
            std::mem::size_of::<PowerThrottlingState>() as u32,
        );
    }
}

#[cfg(not(windows))]
pub(crate) fn disable_power_throttling(_child: &std::process::Child) {}

pub fn spawn(sink: &EventSink, id: &str, path: PathBuf) -> Result<EngineProc, String> {
    let started = Instant::now();
    if !path.exists() {
        return Err(format!("Engine executable not found: {}", path.display()));
    }
    let mut cmd = Command::new(&path);
    if let Some(dir) = path.parent() {
        cmd.current_dir(dir);
    }
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        // Below-normal priority keeps the UI responsive while every core is searching.
        const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
        cmd.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
    }
    let mut child = cmd.spawn().map_err(|e| format!("Failed to start engine: {e}"))?;
    disable_power_throttling(&child);
    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;

    let shared = Arc::new(Mutex::new(Shared {
        session: 0,
        searching: false,
        ignore_bestmoves: 0,
        multipv: 1,
        lines: BTreeMap::new(),
        last_emit: Instant::now(),
        dirty: false,
    }));
    let alive = Arc::new(AtomicBool::new(true));
    let quitting = Arc::new(AtomicBool::new(false));
    let (ctl_tx, ctl_rx) = mpsc::channel::<String>();

    // Reader thread.
    {
        let shared = shared.clone();
        let alive = alive.clone();
        let quitting = quitting.clone();
        let sink = sink.clone();
        let id = id.to_string();
        std::thread::Builder::new()
            .name(format!("engine-reader-{id}"))
            .spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines() {
                    let Ok(line) = line else { break };
                    let line = line.trim();
                    if line.is_empty() {
                        continue;
                    }
                    if line.starts_with("info") {
                        if line.contains("CRITICAL ERROR") {
                            sink(EngineEvent::Status(StatusEvent { engine: id.clone(), status: "error".into(), message: Some(line.to_string()) }));
                            continue;
                        }
                        if let Some(pv) = parse_info(line) {
                            let mut st = shared.lock();
                            if st.ignore_bestmoves > 0 || !st.searching {
                                continue;
                            }
                            st.lines.insert(pv.multipv, pv);
                            st.dirty = true;
                            if st.last_emit.elapsed() >= EMIT_INTERVAL {
                                emit_lines(&sink, &id, &mut st, false, None);
                            }
                        }
                    } else if let Some(rest) = line.strip_prefix("bestmove") {
                        let mut st = shared.lock();
                        if st.ignore_bestmoves > 0 {
                            st.ignore_bestmoves -= 1;
                            continue;
                        }
                        st.searching = false;
                        let bm = rest.split_ascii_whitespace().next().map(|s| s.to_string());
                        emit_lines(&sink, &id, &mut st, true, bm);
                    } else if line.starts_with("id ") || line.starts_with("option ") || line == "uciok" || line == "readyok" {
                        let _ = ctl_tx.send(line.to_string());
                    }
                }
                alive.store(false, Ordering::SeqCst);
                let mut st = shared.lock();
                st.searching = false;
                st.ignore_bestmoves = 0;
                if !quitting.load(Ordering::SeqCst) {
                    sink(EngineEvent::Status(StatusEvent { engine: id.clone(), status: "crashed".into(), message: Some("The engine process exited unexpectedly".into()) }));
                }
            })
            .map_err(|e| e.to_string())?;
    }

    // Flusher thread: delivers throttled updates even when the engine prints rarely.
    {
        let shared = shared.clone();
        let alive = alive.clone();
        let sink = sink.clone();
        let id = id.to_string();
        std::thread::Builder::new()
            .name(format!("engine-flush-{id}"))
            .spawn(move || {
                while alive.load(Ordering::SeqCst) {
                    std::thread::sleep(EMIT_INTERVAL);
                    let mut st = shared.lock();
                    if st.dirty && st.searching && st.ignore_bestmoves == 0 {
                        emit_lines(&sink, &id, &mut st, false, None);
                    }
                }
            })
            .map_err(|e| e.to_string())?;
    }

    let mut proc_ = EngineProc {
        meta: EngineMeta {
            id: id.to_string(),
            name: String::new(),
            author: String::new(),
            path: path.display().to_string(),
            options: vec![],
            startup_ms: 0,
        },
        stdin: Mutex::new(stdin),
        child: Mutex::new(child),
        shared,
        alive,
        quitting,
        applied: Mutex::new(HashMap::new()),
        ctl: Mutex::new(ctl_rx),
    };

    // UCI handshake.
    proc_.write("uci")?;
    {
        let rx = proc_.ctl.lock();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(left) {
                Ok(l) if l == "uciok" => break,
                Ok(l) => {
                    if let Some(n) = l.strip_prefix("id name ") {
                        proc_.meta.name = n.to_string();
                    } else if let Some(a) = l.strip_prefix("id author ") {
                        proc_.meta.author = a.to_string();
                    } else if let Some(o) = parse_option(&l) {
                        proc_.meta.options.push(o);
                    }
                }
                Err(_) => {
                    drop(rx);
                    proc_.quit();
                    return Err("The program did not respond to the UCI handshake. Is it a UCI engine?".into());
                }
            }
        }
    }
    if proc_.meta.name.is_empty() {
        proc_.meta.name = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| id.to_string());
    }
    proc_.set_option_if_changed("UCI_ShowWDL", "true")?;
    proc_.sync(Duration::from_secs(15))?;
    proc_.meta.startup_ms = started.elapsed().as_millis() as u64;
    Ok(proc_)
}

#[derive(Default)]
pub struct EngineManager {
    engines: Mutex<HashMap<String, Arc<EngineProc>>>,
    paths: Mutex<HashMap<String, PathBuf>>,
}

impl EngineManager {
    pub fn get(&self, id: &str) -> Option<Arc<EngineProc>> {
        self.engines.lock().get(id).cloned()
    }

    /// Start (or return the already running) engine. Restarts it if it crashed.
    pub fn ensure(&self, sink: &EventSink, id: &str, path: Option<PathBuf>) -> Result<Arc<EngineProc>, String> {
        if let Some(e) = self.get(id) {
            let same_path = path.as_ref().map(|p| p.display().to_string() == e.meta.path).unwrap_or(true);
            if e.is_alive() && same_path {
                return Ok(e);
            }
            e.quit();
            self.engines.lock().remove(id);
        }
        let path = match path {
            Some(p) => p,
            None => self.paths.lock().get(id).cloned().ok_or_else(|| format!("Unknown engine '{id}'"))?,
        };
        let proc_ = Arc::new(spawn(sink, id, path.clone())?);
        self.paths.lock().insert(id.to_string(), path);
        self.engines.lock().insert(id.to_string(), proc_.clone());
        Ok(proc_)
    }

    pub fn quit(&self, id: &str) {
        if let Some(e) = self.engines.lock().remove(id) {
            e.quit();
        }
    }

    pub fn quit_all(&self) {
        let all: Vec<_> = self.engines.lock().drain().map(|(_, e)| e).collect();
        for e in all {
            e.quit();
        }
    }
}

/// Run the engine's built-in `bench` in a separate short-lived process and report nodes/second.
pub fn bench(path: PathBuf, threads: u32, hash_mb: u32, depth: u32) -> Result<BenchResult, String> {
    let started = Instant::now();
    let mut cmd = Command::new(&path);
    if let Some(dir) = path.parent() {
        cmd.current_dir(dir);
    }
    cmd.args(["bench", &hash_mb.to_string(), &threads.to_string(), &depth.to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let child = cmd.spawn().map_err(|e| e.to_string())?;
    disable_power_throttling(&child);
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
    let grab = |key: &str| -> Option<u64> {
        text.lines().find(|l| l.trim_start().starts_with(key)).and_then(|l| l.split(':').nth(1)).and_then(|v| v.trim().parse().ok())
    };
    Ok(BenchResult {
        nodes: grab("Nodes searched").ok_or("bench output not recognised")?,
        nps: grab("Nodes/second").ok_or("bench output not recognised")?,
        time_ms: grab("Total time (ms)").unwrap_or(0),
        wall_ms: started.elapsed().as_millis() as u64,
        threads,
        hash_mb,
        depth,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchResult {
    pub nodes: u64,
    pub nps: u64,
    pub time_ms: u64,
    pub wall_ms: u64,
    pub threads: u32,
    pub hash_mb: u32,
    pub depth: u32,
}


#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::{channel, Receiver};

    fn stockfish() -> PathBuf {
        let exe = if cfg!(windows) { "stockfish.exe" } else { "stockfish" };
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("engines").join("stockfish").join(exe)
    }

    fn collector() -> (EventSink, Receiver<EngineEvent>) {
        let (tx, rx) = channel();
        let tx = Mutex::new(tx);
        (Arc::new(move |e| { let _ = tx.lock().send(e); }), rx)
    }

    fn wait_done(rx: &Receiver<EngineEvent>, session: u64, secs: u64) -> (AnalysisEvent, Vec<AnalysisEvent>) {
        let deadline = Instant::now() + Duration::from_secs(secs);
        let mut seen = vec![];
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(left).expect("timed out waiting for engine") {
                EngineEvent::Analysis(a) => {
                    if a.done && a.session == session {
                        return (a, seen);
                    }
                    seen.push(a);
                }
                EngineEvent::Status(s) => panic!("unexpected status {:?}", s.status),
            }
        }
    }

    fn req(session: u64, fen: &str, moves: &[&str], multipv: u32, limit: Limit) -> AnalyzeRequest {
        AnalyzeRequest {
            session,
            fen: fen.into(),
            moves: moves.iter().map(|s| s.to_string()).collect(),
            multipv,
            chess960: false,
            limit,
            options: vec![("Threads".into(), "2".into()), ("Hash".into(), "32".into())],
        }
    }

    const START: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

    #[test]
    fn handshake_and_multipv_analysis() {
        let (sink, rx) = collector();
        let e = spawn(&sink, "sf", stockfish()).expect("spawn");
        assert!(e.meta.name.starts_with("Stockfish"), "name was {}", e.meta.name);
        assert!(e.meta.options.iter().any(|o| o.name == "MultiPV"));
        e.analyze(&req(1, START, &[], 3, Limit::Depth { value: 12 })).unwrap();
        let (done, _) = wait_done(&rx, 1, 30);
        assert_eq!(done.lines.len(), 3);
        assert!(done.lines.iter().all(|l| l.depth >= 1 && !l.pv.is_empty()));
        assert!(done.lines[0].wdl.is_some(), "WDL should be enabled");
        assert!(done.bestmove.is_some());
        e.quit();
    }

    #[test]
    fn retargeting_discards_stale_output() {
        let (sink, rx) = collector();
        let e = spawn(&sink, "sf", stockfish()).expect("spawn");
        e.analyze(&req(1, START, &[], 2, Limit::Infinite)).unwrap();
        std::thread::sleep(Duration::from_millis(300));
        // Re-target several times quickly, as when the user scrolls through moves.
        e.analyze(&req(2, START, &["d2d4"], 2, Limit::Infinite)).unwrap();
        e.analyze(&req(3, START, &["e2e4"], 2, Limit::Depth { value: 10 })).unwrap();
        let (done, seen) = wait_done(&rx, 3, 30);
        // Every PV in the final result is a Black move (origin on rank 7/8).
        for l in &done.lines {
            let from_rank = l.pv[0].as_bytes()[1];
            assert!(from_rank == b'7' || from_rank == b'8', "stale line {:?}", l.pv);
        }
        // No event for session 1 or 2 may arrive after the first session-3 event.
        let first3 = seen.iter().position(|a| a.session == 3);
        if let Some(i) = first3 {
            assert!(seen[i..].iter().all(|a| a.session == 3));
        }
        e.quit();
    }

    #[test]
    fn detects_mate() {
        let (sink, rx) = collector();
        let e = spawn(&sink, "sf", stockfish()).expect("spawn");
        e.analyze(&req(7, "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", &[], 1, Limit::Depth { value: 8 })).unwrap();
        let (done, _) = wait_done(&rx, 7, 30);
        assert_eq!(done.lines[0].mate, Some(1));
        assert_eq!(done.bestmove.as_deref(), Some("a1a8"));
        e.quit();
    }

    #[test]
    fn restarts_after_crash() {
        let (sink, rx) = collector();
        let mgr = EngineManager::default();
        let e = mgr.ensure(&sink, "sf", Some(stockfish())).expect("start");
        e.child.lock().kill().unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())).expect("no crash event") {
                EngineEvent::Status(s) if s.status == "crashed" => break,
                _ => continue,
            }
        }
        assert!(!e.is_alive());
        let e2 = mgr.ensure(&sink, "sf", None).expect("restart");
        assert!(e2.is_alive());
        e2.analyze(&req(9, START, &[], 1, Limit::Depth { value: 6 })).unwrap();
        let (done, _) = wait_done(&rx, 9, 30);
        assert!(done.bestmove.is_some());
        mgr.quit_all();
    }
}
