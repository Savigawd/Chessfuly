//! Downloading a player's *completed* games from Lichess and Chess.com through
//! their official public APIs, for study and preparation.
//!
//! - Lichess: `GET https://lichess.org/api/games/user/{username}` streams PGN
//!   (`Accept: application/x-chess-pgn`). We pass `finished=true&ongoing=false`
//!   explicitly, so games in progress are never returned. The API asks for one
//!   request at a time and a one-minute pause after HTTP 429.
//! - Chess.com Published-Data API: `/pub/player/{username}/games/archives`
//!   lists monthly archives; each `/games/{YYYY}/{MM}` holds games the player
//!   has *finished*. Requests are made strictly one after another (the API
//!   only guarantees serial access).
//!
//! Both APIs ask clients to identify themselves in the User-Agent, which names
//! the application and its website (no personal data). No account or token is
//! needed, so Chessfuly stores no credentials.
//!
//! Games are streamed to a temporary PGN file that the regular import
//! pipeline then validates, de-duplicates (by game URL) and inserts.

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

pub const USER_AGENT: &str = concat!("Chessfuly/", env!("CARGO_PKG_VERSION"), " (+https://savigawd.com)");

#[derive(Default)]
pub struct OnlineState {
    pub cancel: AtomicBool,
    pub busy: AtomicBool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    /// "lichess" or "chesscom".
    pub site: String,
    pub username: String,
    /// Only games that ended at or after this time (Unix ms).
    pub since_ms: Option<i64>,
    /// Time classes to keep: any of bullet, blitz, rapid, classical, daily
    /// (correspondence). Empty = all.
    #[serde(default)]
    pub time_classes: Vec<String>,
    #[serde(default)]
    pub rated_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub bytes: u64,
    pub games: u64,
    pub step: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    pub path: String,
    pub bytes: u64,
    pub games: u64,
    /// Chess.com: games left out because of variant / time class / rated filters.
    pub skipped: u64,
    /// When the download started (Unix ms), to resume from next time.
    pub started_ms: i64,
    pub ms: u64,
}

pub fn valid_username(name: &str) -> bool {
    // Both sites allow letters, digits, '_' and '-' (Lichess 2–30, Chess.com 3–25).
    (2..=30).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .user_agent(USER_AGENT)
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(Duration::from_secs(90))
        .build()
}

struct Ctx<'a> {
    state: &'a OnlineState,
    progress: &'a dyn Fn(DownloadProgress),
    site_name: &'static str,
    bytes: u64,
    games: u64,
    last_emit: Instant,
}

impl Ctx<'_> {
    fn cancelled(&self) -> bool {
        self.state.cancel.load(Ordering::Relaxed)
    }
    fn emit(&mut self, step: &str, force: bool) {
        if force || self.last_emit.elapsed() > Duration::from_millis(200) {
            self.last_emit = Instant::now();
            (self.progress)(DownloadProgress { bytes: self.bytes, games: self.games, step: step.to_string() });
        }
    }
    /// GET with the documented 429 handling: wait a minute, then retry (3 tries).
    fn get(&mut self, agent: &ureq::Agent, url: &str, accept: &str) -> Result<ureq::Response, String> {
        for attempt in 0..4 {
            if self.cancelled() {
                return Err("cancelled".into());
            }
            match agent.get(url).set("Accept", accept).call() {
                Ok(r) => return Ok(r),
                Err(ureq::Error::Status(429, _)) if attempt < 3 => {
                    for s in (1..=60).rev() {
                        if self.cancelled() {
                            return Err("cancelled".into());
                        }
                        self.emit(&format!("{} asked us to slow down; retrying in {s} s", self.site_name), true);
                        std::thread::sleep(Duration::from_secs(1));
                    }
                }
                Err(ureq::Error::Status(404, _)) => return Err(format!("No player with that name on {}.", self.site_name)),
                Err(ureq::Error::Status(410, _)) => return Err(format!("{} says this data is no longer available.", self.site_name)),
                Err(ureq::Error::Status(429, _)) => return Err(format!("{} is rate limiting requests. Try again in a few minutes.", self.site_name)),
                Err(ureq::Error::Status(code, _)) => return Err(format!("{} answered HTTP {code}.", self.site_name)),
                Err(ureq::Error::Transport(t)) => return Err(format!("Could not reach {}: {t}", self.site_name)),
            }
        }
        Err(format!("{} is rate limiting requests. Try again in a few minutes.", self.site_name))
    }
}

fn count_games(buf: &[u8]) -> u64 {
    buf.windows(7).filter(|w| *w == b"[Event ").count() as u64
}

pub fn download(req: &DownloadRequest, dir: &Path, state: &OnlineState, progress: &dyn Fn(DownloadProgress)) -> Result<DownloadResult, String> {
    if !valid_username(&req.username) {
        return Err("Enter a valid username (letters, digits, _ and -).".into());
    }
    if state.busy.swap(true, Ordering::SeqCst) {
        return Err("Another online import is already running.".into());
    }
    state.cancel.store(false, Ordering::SeqCst);
    let started_ms = now_ms();
    let started = Instant::now();
    let _ = std::fs::create_dir_all(dir);
    let path = dir.join(format!("{}-{}-{}.pgn", req.site, req.username.to_lowercase(), started_ms));
    let result = (|| {
        let mut file = std::io::BufWriter::new(std::fs::File::create(&path).map_err(|e| e.to_string())?);
        let site_name = match req.site.as_str() {
            "lichess" => "Lichess",
            "chesscom" => "Chess.com",
            _ => return Err("Unknown site".to_string()),
        };
        let mut ctx = Ctx { state, progress, site_name, bytes: 0, games: 0, last_emit: Instant::now() };
        let skipped = match req.site.as_str() {
            "lichess" => lichess(req, &mut ctx, &mut file)?,
            _ => chesscom(req, &mut ctx, &mut file)?,
        };
        file.flush().map_err(|e| e.to_string())?;
        ctx.emit("Downloaded", true);
        Ok(DownloadResult {
            path: path.display().to_string(),
            bytes: ctx.bytes,
            games: ctx.games,
            skipped,
            started_ms,
            ms: started.elapsed().as_millis() as u64,
        })
    })();
    state.busy.store(false, Ordering::SeqCst);
    if result.is_err() {
        let _ = std::fs::remove_file(&path);
    }
    result
}

fn lichess(req: &DownloadRequest, ctx: &mut Ctx, out: &mut impl Write) -> Result<u64, String> {
    let mut url = format!(
        "https://lichess.org/api/games/user/{}?finished=true&ongoing=false&clocks=true&evals=true&opening=true",
        req.username
    );
    if let Some(since) = req.since_ms {
        // The API's documented minimum timestamp.
        url.push_str(&format!("&since={}", since.max(1_356_998_400_070)));
    }
    if req.rated_only {
        url.push_str("&rated=true");
    }
    let perf: Vec<&str> = req
        .time_classes
        .iter()
        .filter_map(|t| match t.as_str() {
            "bullet" => Some("bullet"),
            "blitz" => Some("blitz"),
            "rapid" => Some("rapid"),
            "classical" => Some("classical"),
            "daily" => Some("correspondence"),
            _ => None,
        })
        .collect();
    if !perf.is_empty() {
        url.push_str(&format!("&perfType={}", perf.join(",")));
    } else {
        // Standard chess only (the board does not play variants other than 960).
        url.push_str("&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence,chess960");
    }
    ctx.emit("Connecting to Lichess…", true);
    let agent = agent();
    let resp = ctx.get(&agent, &url, "application/x-chess-pgn")?;
    let mut reader = resp.into_reader();
    let mut buf = vec![0u8; 64 * 1024];
    let mut tail: Vec<u8> = Vec::new();
    loop {
        if ctx.cancelled() {
            return Err("cancelled".into());
        }
        let n = reader.read(&mut buf).map_err(|e| format!("Download interrupted: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        ctx.bytes += n as u64;
        // Count "[Event " across chunk boundaries.
        tail.extend_from_slice(&buf[..n]);
        ctx.games += count_games(&tail);
        let keep = tail.len().min(6);
        tail.drain(..tail.len() - keep);
        ctx.emit("Downloading from Lichess (the API streams about 25 games per second)", false);
    }
    Ok(0)
}

fn chesscom(req: &DownloadRequest, ctx: &mut Ctx, out: &mut impl Write) -> Result<u64, String> {
    let user = req.username.to_lowercase();
    let agent = agent();
    ctx.emit("Listing monthly archives on Chess.com…", true);
    let archives: serde_json::Value = ctx
        .get(&agent, &format!("https://api.chess.com/pub/player/{user}/games/archives"), "application/json")?
        .into_json()
        .map_err(|e| format!("Unexpected answer from Chess.com: {e}"))?;
    let mut months: Vec<String> = archives["archives"]
        .as_array()
        .map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect())
        .unwrap_or_default();
    // Keep months that can contain games ending at/after since_ms.
    if let Some(since) = req.since_ms {
        let (y, m) = year_month(since);
        months.retain(|u| {
            let mut parts = u.rsplit('/');
            let mm = parts.next().and_then(|s| s.parse::<i32>().ok()).unwrap_or(0);
            let yy = parts.next().and_then(|s| s.parse::<i32>().ok()).unwrap_or(0);
            (yy, mm) >= (y, m)
        });
    }
    let total = months.len();
    let mut skipped = 0u64;
    for (i, url) in months.iter().enumerate() {
        if !url.starts_with("https://api.chess.com/pub/player/") {
            continue; // only ever follow the API's own links
        }
        ctx.emit(&format!("Downloading month {} of {total} from Chess.com", i + 1), true);
        let month: serde_json::Value = ctx
            .get(&agent, url, "application/json")?
            .into_json()
            .map_err(|e| format!("Unexpected answer from Chess.com: {e}"))?;
        for g in month["games"].as_array().into_iter().flatten() {
            let rules = g["rules"].as_str().unwrap_or("chess");
            let class = g["time_class"].as_str().unwrap_or("");
            let end_ms = g["end_time"].as_i64().unwrap_or(0) * 1000;
            let keep = (rules == "chess" || rules == "chess960")
                && (req.time_classes.is_empty() || req.time_classes.iter().any(|t| t == class))
                && (!req.rated_only || g["rated"].as_bool().unwrap_or(false))
                && req.since_ms.map_or(true, |s| end_ms >= s);
            let Some(pgn) = g["pgn"].as_str().filter(|_| keep) else {
                skipped += 1;
                continue;
            };
            out.write_all(pgn.trim().as_bytes()).map_err(|e| e.to_string())?;
            out.write_all(b"\n\n").map_err(|e| e.to_string())?;
            ctx.bytes += pgn.len() as u64 + 2;
            ctx.games += 1;
        }
        ctx.emit(&format!("Downloaded month {} of {total} from Chess.com", i + 1), true);
    }
    Ok(skipped)
}

/// (year, month) in UTC for a Unix-ms timestamp.
fn year_month(ms: i64) -> (i32, i32) {
    // Civil-from-days (Howard Hinnant), enough for archive filtering.
    let days = ms.div_euclid(86_400_000);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    ((if m <= 2 { y + 1 } else { y }) as i32, m as i32)
}

/// Delete a downloaded file, only inside the downloads folder.
pub fn discard(dir: &Path, path: &str) -> Result<(), String> {
    let p = PathBuf::from(path);
    let dir = dir.canonicalize().map_err(|e| e.to_string())?;
    let p = p.canonicalize().map_err(|e| e.to_string())?;
    if !p.starts_with(&dir) {
        return Err("Refusing to delete a file outside the downloads folder".into());
    }
    std::fs::remove_file(p).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usernames() {
        assert!(valid_username("Magnus_Carlsen-1"));
        assert!(!valid_username("a"));
        assert!(!valid_username("../etc"));
        assert!(!valid_username("name?x=1"));
        assert!(!valid_username("spaced name"));
    }

    #[test]
    fn months() {
        assert_eq!(year_month(0), (1970, 1));
        assert_eq!(year_month(1_704_067_200_000), (2024, 1)); // 2024-01-01T00:00Z
        assert_eq!(year_month(1_709_251_199_000), (2024, 2)); // 2024-02-29T23:59:59Z
        assert_eq!(year_month(1_798_761_600_000), (2027, 1)); // 2027-01-01T00:00Z
    }

    #[test]
    fn counts_games_across_boundaries() {
        assert_eq!(count_games(b"[Event \"a\"]\n\n1. e4 *\n\n[Event \"b\"]"), 2);
    }
}
