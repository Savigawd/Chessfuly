//! Chessfuly desktop backend.

mod db;
mod migrate;
mod pgnsplit;
mod online;
mod engine;
mod system;
mod uci;

use engine::{AnalyzeRequest, BenchResult, EngineEvent, EngineManager, EngineMeta, EventSink};
use serde::Serialize;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

/// Forward engine events to the webview.
fn sink(app: &AppHandle) -> EventSink {
    let app = app.clone();
    Arc::new(move |ev| {
        let _ = match ev {
            EngineEvent::Analysis(a) => app.emit("engine://analysis", a),
            EngineEvent::Status(s) => app.emit("engine://status", s),
        };
    })
}

type CmdResult<T> = Result<T, String>;

// ---------------------------------------------------------------------------
// Paths & logging

fn data_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn log_dir(app: &AppHandle) -> PathBuf {
    app.path().app_log_dir().unwrap_or_else(|_| std::env::temp_dir().join("Chessfuly"))
}

fn append_log(dir: &PathBuf, level: &str, msg: &str) {
    let _ = std::fs::create_dir_all(dir);
    let path = dir.join("chessfuly.log");
    // Simple size-based rotation (2 MB).
    if std::fs::metadata(&path).map(|m| m.len() > 2 * 1024 * 1024).unwrap_or(false) {
        let _ = std::fs::rename(&path, dir.join("chessfuly.old.log"));
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let _ = writeln!(f, "{ts} [{level}] {msg}");
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppPaths {
    data: String,
    logs: String,
    databases: String,
    engines: String,
    default_database: String,
}

#[tauri::command]
fn app_paths(app: AppHandle) -> CmdResult<AppPaths> {
    let data = data_dir(&app)?;
    let dbs = data.join("databases");
    Ok(AppPaths {
        data: data.display().to_string(),
        logs: log_dir(&app).display().to_string(),
        databases: dbs.display().to_string(),
        engines: data.join("engines").display().to_string(),
        default_database: dbs.join("My Games.chessfuly.db").display().to_string(),
    })
}

#[tauri::command]
fn diag_log(app: AppHandle, level: String, message: String) {
    append_log(&log_dir(&app), &level, &message);
}

#[tauri::command]
fn system_info() -> system::SystemInfo {
    system::detect()
}

// ---------------------------------------------------------------------------
// Engines

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BundledEngine {
    id: String,
    name: String,
    path: String,
    exists: bool,
    license: String,
}

fn bundled_stockfish(app: &AppHandle) -> PathBuf {
    let exe = if cfg!(windows) { "stockfish.exe" } else { "stockfish" };
    let mut candidates = vec![];
    if let Ok(res) = app.path().resource_dir() {
        candidates.push(res.join("engines").join("stockfish").join(exe));
        candidates.push(res.join("resources").join("engines").join("stockfish").join(exe));
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("engines").join("stockfish").join(exe));
    let found = candidates.iter().find(|p| p.exists()).cloned().unwrap_or_else(|| candidates[0].clone());
    strip_verbatim(found)
}

/// Tauri's resource dir is a `\\?\C:\...` verbatim path on Windows. It works for spawning, but it
/// is confusing to show users and breaks child processes that re-parse their own path.
fn strip_verbatim(p: PathBuf) -> PathBuf {
    let s = p.display().to_string();
    match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
        _ => p,
    }
}

/// `stockfish` is the interactive analysis engine; `stockfish:<task>` ids (e.g. `stockfish:review`)
/// are extra instances of the bundled engine used by background jobs.
fn is_bundled_id(id: &str) -> bool {
    id == "stockfish" || id.starts_with("stockfish:")
}

#[tauri::command]
fn engine_bundled(app: AppHandle) -> Vec<BundledEngine> {
    let sf = bundled_stockfish(&app);
    vec![BundledEngine {
        id: "stockfish".into(),
        name: "Stockfish 19".into(),
        exists: sf.exists(),
        path: sf.display().to_string(),
        license: "GPL-3.0-or-later".into(),
    }]
}

#[tauri::command(async)]
fn engine_start(app: AppHandle, engines: State<'_, EngineManager>, id: String, path: Option<String>) -> CmdResult<EngineMeta> {
    let path = match path {
        Some(p) => Some(PathBuf::from(p)),
        None if is_bundled_id(&id) => Some(bundled_stockfish(&app)),
        None => None,
    };
    let e = engines.ensure(&sink(&app), &id, path).map_err(|e| {
        append_log(&log_dir(&app), "error", &format!("engine_start {id}: {e}"));
        e
    })?;
    Ok(e.meta.clone())
}

#[tauri::command(async)]
fn engine_analyze(app: AppHandle, engines: State<'_, EngineManager>, id: String, request: AnalyzeRequest) -> CmdResult<()> {
    let e = match engines.get(&id) {
        Some(e) if e.is_alive() => e,
        // Crash recovery: restart transparently with the last known path.
        _ => {
            append_log(&log_dir(&app), "warn", &format!("restarting engine {id}"));
            let path = if is_bundled_id(&id) { Some(bundled_stockfish(&app)) } else { None };
            engines.ensure(&sink(&app), &id, path)?
        }
    };
    e.analyze(&request)
}

#[tauri::command(async)]
fn engine_stop(engines: State<'_, EngineManager>, id: String) -> CmdResult<()> {
    match engines.get(&id) {
        Some(e) => e.stop(),
        None => Ok(()),
    }
}

#[tauri::command(async)]
fn engine_new_game(engines: State<'_, EngineManager>, id: String) -> CmdResult<()> {
    match engines.get(&id) {
        Some(e) => e.new_game(),
        None => Ok(()),
    }
}

#[tauri::command(async)]
fn engine_quit(engines: State<'_, EngineManager>, id: String) {
    engines.quit(&id);
}

#[tauri::command(async)]
fn engine_bench(app: AppHandle, path: Option<String>, threads: u32, hash_mb: u32, depth: u32) -> CmdResult<BenchResult> {
    let p = path.map(PathBuf::from).unwrap_or_else(|| bundled_stockfish(&app));
    engine::bench(p, threads.max(1), hash_mb.max(1), depth.clamp(1, 30))
}

// ---------------------------------------------------------------------------
// Databases

#[tauri::command(async)]
fn db_save(dbs: State<'_, db::DbManager>, path: String, game: db::SaveGame) -> CmdResult<db::SaveResult> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::save_game(&conn, &game)
}

#[tauri::command(async)]
fn db_query(dbs: State<'_, db::DbManager>, path: String, query: db::GameQuery) -> CmdResult<db::GamePage> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::query_games(&conn, &query)
}

#[tauri::command(async)]
fn db_get(dbs: State<'_, db::DbManager>, path: String, id: i64) -> CmdResult<String> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::get_pgn(&conn, id)
}

#[tauri::command(async)]
fn db_delete(dbs: State<'_, db::DbManager>, path: String, ids: Vec<i64>) -> CmdResult<usize> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::delete_games(&conn, &ids)
}

#[tauri::command(async)]
fn db_favorite(dbs: State<'_, db::DbManager>, path: String, id: i64, favorite: bool) -> CmdResult<()> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::set_favorite(&conn, id, favorite)
}

#[tauri::command(async)]
fn db_import_batch(dbs: State<'_, db::DbManager>, path: String, games: Vec<db::SaveGame>, options: db::ImportOptions) -> CmdResult<db::ImportResult> {
    let c = dbs.get(&PathBuf::from(path))?;
    let mut conn = c.lock();
    db::import_batch(&mut conn, &games, &options)
}

#[tauri::command(async)]
fn db_explore(dbs: State<'_, db::DbManager>, path: String, hash: i64) -> CmdResult<db::ExplorerResult> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::explore(&conn, hash)
}

#[tauri::command(async)]
fn db_collections(dbs: State<'_, db::DbManager>, path: String) -> CmdResult<Vec<db::Collection>> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::list_collections(&conn)
}

#[tauri::command(async)]
fn db_collection_create(dbs: State<'_, db::DbManager>, path: String, name: String) -> CmdResult<i64> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::create_collection(&conn, &name)
}

#[tauri::command(async)]
fn db_collection_rename(dbs: State<'_, db::DbManager>, path: String, id: i64, name: String) -> CmdResult<()> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::rename_collection(&conn, id, &name)
}

#[tauri::command(async)]
fn db_collection_delete(dbs: State<'_, db::DbManager>, path: String, id: i64) -> CmdResult<()> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::delete_collection(&conn, id)
}

#[tauri::command(async)]
fn db_set_collection(dbs: State<'_, db::DbManager>, path: String, ids: Vec<i64>, collection: Option<i64>) -> CmdResult<usize> {
    let c = dbs.get(&PathBuf::from(path))?;
    let mut conn = c.lock();
    db::set_collection(&mut conn, &ids, collection)
}

#[tauri::command(async)]
fn db_stats(dbs: State<'_, db::DbManager>, path: String) -> CmdResult<db::DbStats> {
    let p = PathBuf::from(path);
    let c = dbs.get(&p)?;
    let conn = c.lock();
    db::stats(&conn, &p)
}

#[tauri::command(async)]
fn db_remove_duplicates(dbs: State<'_, db::DbManager>, path: String) -> CmdResult<usize> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::remove_duplicates(&conn)
}

#[tauri::command(async)]
fn db_backup(dbs: State<'_, db::DbManager>, path: String, dest: String) -> CmdResult<()> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::backup(&conn, &PathBuf::from(dest))
}

#[tauri::command(async)]
fn db_merge(dbs: State<'_, db::DbManager>, path: String, other: String) -> CmdResult<db::ImportResult> {
    let p = PathBuf::from(&path);
    let o = PathBuf::from(&other);
    if p == o {
        return Err("Cannot merge a database into itself".into());
    }
    let c = dbs.get(&p)?;
    let mut conn = c.lock();
    db::merge_from(&mut conn, &o)
}

#[tauri::command(async)]
fn db_export_pgn(dbs: State<'_, db::DbManager>, path: String, query: db::GameQuery, out: String, overwrite: bool) -> CmdResult<u64> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::export_pgn(&conn, &query, &PathBuf::from(out), overwrite)
}

#[tauri::command(async)]
fn db_bulk_begin(dbs: State<'_, db::DbManager>, path: String) -> CmdResult<()> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::begin_bulk(&conn)
}

#[tauri::command(async)]
fn db_bulk_end(dbs: State<'_, db::DbManager>, path: String) -> CmdResult<u64> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::end_bulk(&conn)
}

#[tauri::command(async)]
fn db_unindexed_count(dbs: State<'_, db::DbManager>, path: String) -> CmdResult<i64> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::unindexed_count(&conn)
}

#[tauri::command(async)]
fn db_unindexed_games(dbs: State<'_, db::DbManager>, path: String, after_id: i64, limit: i64) -> CmdResult<Vec<db::PgnRow>> {
    let c = dbs.get(&PathBuf::from(path))?;
    let conn = c.lock();
    db::unindexed_games(&conn, after_id, limit)
}

#[tauri::command(async)]
fn db_set_positions(dbs: State<'_, db::DbManager>, path: String, items: Vec<db::GamePositions>) -> CmdResult<usize> {
    let c = dbs.get(&PathBuf::from(path))?;
    let mut conn = c.lock();
    db::set_positions(&mut conn, &items)
}

// ---------------------------------------------------------------------------
// Online imports (completed games only; see online.rs)

fn downloads_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("downloads"))
}

#[tauri::command(async)]
fn online_download(app: AppHandle, state: State<'_, online::OnlineState>, request: online::DownloadRequest) -> CmdResult<online::DownloadResult> {
    let dir = downloads_dir(&app)?;
    let emitter = app.clone();
    let res = online::download(&request, &dir, &state, &move |p| {
        let _ = emitter.emit("online-progress", p);
    });
    let msg = match &res {
        Ok(r) => format!("online download {} {}: {} games, {} skipped, {} bytes in {} ms", request.site, request.username, r.games, r.skipped, r.bytes, r.ms),
        Err(e) => format!("online download {} {} failed: {e}", request.site, request.username),
    };
    append_log(&log_dir(&app), if res.is_ok() { "info" } else { "warn" }, &msg);
    res
}

#[tauri::command]
fn online_cancel(state: State<'_, online::OnlineState>) {
    state.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
}

#[tauri::command]
fn online_discard(app: AppHandle, path: String) -> CmdResult<()> {
    online::discard(&downloads_dir(&app)?, &path)
}

/// Databases in the app's databases folder, plus their sizes.
#[tauri::command(async)]
fn db_list(app: AppHandle) -> CmdResult<Vec<(String, u64)>> {
    let dir = data_dir(&app)?.join("databases");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut out = vec![];
    for e in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        let p = e.path();
        let name = p.to_string_lossy();
        // Databases created before the rename keep their old extension.
        if name.ends_with(".chessfuly.db") || name.ends_with(".chessfull.db") {
            out.push((p.display().to_string(), e.metadata().map(|m| m.len()).unwrap_or(0)));
        }
    }
    out.sort();
    Ok(out)
}

/// Complete raw games from a PGN file, read in chunks (streaming import).
#[tauri::command(async)]
fn pgn_read_games(path: String, offset: u64, max_bytes: u64) -> CmdResult<pgnsplit::GamesChunk> {
    pgnsplit::read_games(&path, offset, max_bytes)
}

// ---------------------------------------------------------------------------
// Files (paths come from the user's own open/save dialogs)

const MAX_TEXT_FILE: u64 = 512 * 1024 * 1024;

#[tauri::command(async)]
fn fs_read_text(path: String) -> CmdResult<String> {
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_TEXT_FILE {
        return Err("File is too large to open directly; import it into a database instead".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    // Accept UTF-8 and fall back to Latin-1 (common for older PGN files).
    Ok(match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => e.into_bytes().iter().map(|&b| b as char).collect(),
    })
}

#[tauri::command(async)]
fn fs_write_text(path: String, contents: String) -> CmdResult<()> {
    let tmp = format!("{path}.tmp");
    std::fs::write(&tmp, contents).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Must run before the webview starts so its stored settings are carried over too.
    let migrated = migrate::carry_over();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(EngineManager::default())
        .manage(db::DbManager::default())
        .manage(online::OnlineState::default())
        .setup(move |app| {
            let logs = log_dir(app.handle());
            append_log(&logs, "info", &format!("Chessfuly {} starting", env!("CARGO_PKG_VERSION")));
            for line in &migrated {
                append_log(&logs, "info", line);
            }
            let hook_dir = logs.clone();
            let default_hook = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                append_log(&hook_dir, "panic", &info.to_string());
                default_hook(info);
            }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_paths,
            diag_log,
            system_info,
            engine_bundled,
            engine_start,
            engine_analyze,
            engine_stop,
            engine_new_game,
            engine_quit,
            engine_bench,
            db_save,
            db_query,
            db_get,
            db_delete,
            db_favorite,
            db_import_batch,
            db_explore,
            db_collections,
            db_collection_create,
            db_collection_rename,
            db_collection_delete,
            db_set_collection,
            db_stats,
            db_remove_duplicates,
            db_backup,
            db_merge,
            db_list,
            db_export_pgn,
            db_bulk_begin,
            db_bulk_end,
            db_unindexed_count,
            db_unindexed_games,
            db_set_positions,
            online_download,
            online_cancel,
            online_discard,
            pgn_read_games,
            fs_read_text,
            fs_write_text,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Chessfuly");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            handle.state::<EngineManager>().quit_all();
        }
    });
}
