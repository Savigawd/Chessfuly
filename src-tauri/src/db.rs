//! Local SQLite game databases.
//!
//! Each database is a single `.chessfuly.db` file (WAL mode). Game metadata is
//! stored in indexed columns for fast filtering; the full PGN (with variations
//! and annotations) is stored alongside. A per-game content hash supports
//! duplicate detection.

use parking_lot::Mutex;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, ToSql};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

const SCHEMA_VERSION: i64 = 3;

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

pub fn open(path: &Path) -> Result<Connection, String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let conn = Connection::open(path).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "PRAGMA journal_mode=WAL;
         PRAGMA synchronous=NORMAL;
         PRAGMA foreign_keys=ON;
         PRAGMA temp_store=MEMORY;
         -- The position index is a B-tree keyed by a random-looking hash, so inserts
         -- touch pages all over it: a large page cache and memory-mapped reads keep
         -- bulk imports from becoming I/O bound (measured: see docs/DATABASE.md).
         PRAGMA cache_size=-262144;
         PRAGMA mmap_size=1073741824;
         CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS collections(
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            parent_id INTEGER REFERENCES collections(id) ON DELETE CASCADE,
            created_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS games(
            id INTEGER PRIMARY KEY,
            white TEXT NOT NULL DEFAULT '',
            black TEXT NOT NULL DEFAULT '',
            white_elo INTEGER,
            black_elo INTEGER,
            result TEXT NOT NULL DEFAULT '*',
            date TEXT NOT NULL DEFAULT '',
            event TEXT NOT NULL DEFAULT '',
            site TEXT NOT NULL DEFAULT '',
            round TEXT NOT NULL DEFAULT '',
            eco TEXT NOT NULL DEFAULT '',
            opening TEXT NOT NULL DEFAULT '',
            time_control TEXT NOT NULL DEFAULT '',
            variant TEXT NOT NULL DEFAULT 'standard',
            ply_count INTEGER NOT NULL DEFAULT 0,
            moves TEXT NOT NULL DEFAULT '',
            pgn TEXT NOT NULL,
            hash TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT 'local',
            source_id TEXT,
            favorite INTEGER NOT NULL DEFAULT 0,
            collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            viewed_at INTEGER
         );
         CREATE INDEX IF NOT EXISTS idx_games_white ON games(white COLLATE NOCASE);
         CREATE INDEX IF NOT EXISTS idx_games_black ON games(black COLLATE NOCASE);
         CREATE INDEX IF NOT EXISTS idx_games_date ON games(date);
         CREATE INDEX IF NOT EXISTS idx_games_eco ON games(eco);
         CREATE INDEX IF NOT EXISTS idx_games_hash ON games(hash);
         CREATE INDEX IF NOT EXISTS idx_games_viewed ON games(viewed_at);
         CREATE INDEX IF NOT EXISTS idx_games_source ON games(source, source_id);
         CREATE INDEX IF NOT EXISTS idx_games_collection ON games(collection_id);",
    )
    .map_err(|e| e.to_string())?;
    // Position index for position search and the opening explorer (schema v3).
    //
    // One row per (game, ply) for the first INDEX_PLIES plies of the main line.
    // `hash` is a 52-bit Zobrist-style hash of placement + side to move +
    // castling + legal en passant, computed by the frontend so it matches the
    // board exactly; `next` is the move played from that position and `res`
    // the game result (1 white win, 0 draw, -1 black win, NULL unfinished),
    // stored here so the explorer aggregates from the index alone.
    //
    // Rows are appended in game order; the hash lookup goes through the
    // covering index idx_positions_hash. Bulk imports drop that index and
    // rebuild it once at the end (see begin_bulk / end_bulk): inserting
    // millions of random keys into a live B-tree is ~20x slower.
    let version: i64 = conn
        .query_row("SELECT CAST(value AS INTEGER) FROM meta WHERE key='schema_version'", [], |r| r.get(0))
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or(SCHEMA_VERSION);
    if version < 3 {
        // v2 stored positions in a WITHOUT ROWID table keyed by hash; rebuild from the games.
        conn.execute_batch("DROP TABLE IF EXISTS positions;").map_err(|e| e.to_string())?;
        conn.execute("INSERT INTO meta(key, value) VALUES('reindex_needed', '1') ON CONFLICT(key) DO UPDATE SET value='1'", [])
            .map_err(|e| e.to_string())?;
    }
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS positions(
            game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
            ply INTEGER NOT NULL,
            hash INTEGER NOT NULL,
            next TEXT,
            res INTEGER
         );
         CREATE INDEX IF NOT EXISTS idx_positions_game ON positions(game_id);
         CREATE INDEX IF NOT EXISTS idx_positions_hash ON positions(hash, next, res, game_id);",
    )
    .map_err(|e| e.to_string())?;    conn.execute(
        "INSERT INTO meta(key, value) VALUES('schema_version', ?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![SCHEMA_VERSION.to_string()],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

/// How many main-line plies are indexed per game (position search / explorer depth).
pub const INDEX_PLIES: usize = 60;

fn result_code(result: &str) -> Option<i64> {
    match result {
        "1-0" => Some(1),
        "0-1" => Some(-1),
        "1/2-1/2" => Some(0),
        _ => None,
    }
}

fn insert_positions(conn: &Connection, game_id: i64, hashes: &[i64], moves: &str, result: &str) -> Result<(), String> {
    let mut stmt = conn
        .prepare_cached("INSERT INTO positions(hash, game_id, ply, next, res) VALUES(?1, ?2, ?3, ?4, ?5)")
        .map_err(|e| e.to_string())?;
    let res = result_code(result);
    let mut mv = moves.split_ascii_whitespace();
    for (ply, h) in hashes.iter().take(INDEX_PLIES + 1).enumerate() {
        let next = mv.next();
        stmt.execute(params![h, game_id, ply as i64, next, res]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveGame {
    pub id: Option<i64>,
    pub headers: HashMap<String, String>,
    pub pgn: String,
    /// Mainline moves in UCI, space separated.
    pub moves: String,
    pub ply_count: i64,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub source_id: Option<String>,
    /// Position hashes along the main line, starting with the initial position.
    #[serde(default)]
    pub positions: Option<Vec<i64>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameRow {
    pub id: i64,
    pub white: String,
    pub black: String,
    pub white_elo: Option<i64>,
    pub black_elo: Option<i64>,
    pub result: String,
    pub date: String,
    pub event: String,
    pub site: String,
    pub eco: String,
    pub opening: String,
    pub time_control: String,
    pub ply_count: i64,
    pub favorite: bool,
    pub source: String,
    pub updated_at: i64,
    pub viewed_at: Option<i64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameQuery {
    pub text: Option<String>,
    pub player: Option<String>,
    pub result: Option<String>,
    pub eco: Option<String>,
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub favorites: Option<bool>,
    pub collection_id: Option<i64>,
    /// Prefix of mainline UCI moves.
    pub moves_prefix: Option<String>,
    /// Games that reached this position (hash from the position index) within the indexed plies.
    pub position_hash: Option<i64>,
    pub sort: Option<String>,
    pub desc: Option<bool>,
    pub offset: Option<i64>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamePage {
    pub total: i64,
    pub rows: Vec<GameRow>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResult {
    pub id: i64,
    pub duplicate_of: Option<i64>,
}

fn h<'a>(m: &'a HashMap<String, String>, k: &str) -> &'a str {
    m.get(k).map(|s| s.as_str()).filter(|s| *s != "?").unwrap_or("")
}

fn elo(m: &HashMap<String, String>, k: &str) -> Option<i64> {
    m.get(k).and_then(|v| v.trim().parse().ok())
}

pub fn content_hash(headers: &HashMap<String, String>, moves: &str) -> String {
    let mut s = sha1_smol::Sha1::new();
    for k in ["White", "Black", "Date", "Result"] {
        s.update(h(headers, k).to_lowercase().as_bytes());
        s.update(b"\x1f");
    }
    s.update(h(headers, "FEN").as_bytes());
    s.update(b"\x1f");
    s.update(moves.as_bytes());
    s.digest().to_string()
}

pub fn save_game(conn: &Connection, g: &SaveGame) -> Result<SaveResult, String> {
    let hm = &g.headers;
    let hash = content_hash(hm, &g.moves);
    let ts = now();
    let variant = {
        let v = h(hm, "Variant").to_lowercase();
        if v.contains("960") || v.contains("fischer") {
            "chess960"
        } else {
            "standard"
        }
    };
    if let Some(id) = g.id {
        let n = conn
            .execute(
                "UPDATE games SET white=?1, black=?2, white_elo=?3, black_elo=?4, result=?5, date=?6, event=?7, site=?8,
                 round=?9, eco=?10, opening=?11, time_control=?12, variant=?13, ply_count=?14, moves=?15, pgn=?16, hash=?17,
                 updated_at=?18 WHERE id=?19",
                params![
                    h(hm, "White"), h(hm, "Black"), elo(hm, "WhiteElo"), elo(hm, "BlackElo"),
                    hm.get("Result").map(|s| s.as_str()).unwrap_or("*"), h(hm, "Date"), h(hm, "Event"), h(hm, "Site"),
                    h(hm, "Round"), h(hm, "ECO"), h(hm, "Opening"), h(hm, "TimeControl"), variant, g.ply_count,
                    g.moves, g.pgn, hash, ts, id
                ],
            )
            .map_err(|e| e.to_string())?;
        if n > 0 {
            if let Some(p) = &g.positions {
                conn.execute("DELETE FROM positions WHERE game_id=?1", params![id]).map_err(|e| e.to_string())?;
                insert_positions(conn, id, p, &g.moves, hm.get("Result").map(|s| s.as_str()).unwrap_or("*"))?;
            }
            return Ok(SaveResult { id, duplicate_of: None });
        }
    }
    let duplicate_of: Option<i64> = conn
        .query_row("SELECT id FROM games WHERE hash=?1 LIMIT 1", params![hash], |r| r.get(0))
        .optional()
        .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO games(white, black, white_elo, black_elo, result, date, event, site, round, eco, opening,
         time_control, variant, ply_count, moves, pgn, hash, source, source_id, created_at, updated_at, viewed_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?20,?20)",
        params![
            h(hm, "White"), h(hm, "Black"), elo(hm, "WhiteElo"), elo(hm, "BlackElo"),
            hm.get("Result").map(|s| s.as_str()).unwrap_or("*"), h(hm, "Date"), h(hm, "Event"), h(hm, "Site"),
            h(hm, "Round"), h(hm, "ECO"), h(hm, "Opening"), h(hm, "TimeControl"), variant, g.ply_count,
            g.moves, g.pgn, hash, g.source.as_deref().unwrap_or("local"), g.source_id, ts
        ],
    )
    .map_err(|e| e.to_string())?;
    let id = conn.last_insert_rowid();
    if let Some(p) = &g.positions {
        insert_positions(conn, id, p, &g.moves, hm.get("Result").map(|s| s.as_str()).unwrap_or("*"))?;
    }
    Ok(SaveResult { id, duplicate_of })
}

fn row_to_game(r: &rusqlite::Row) -> rusqlite::Result<GameRow> {
    Ok(GameRow {
        id: r.get(0)?,
        white: r.get(1)?,
        black: r.get(2)?,
        white_elo: r.get(3)?,
        black_elo: r.get(4)?,
        result: r.get(5)?,
        date: r.get(6)?,
        event: r.get(7)?,
        site: r.get(8)?,
        eco: r.get(9)?,
        opening: r.get(10)?,
        time_control: r.get(11)?,
        ply_count: r.get(12)?,
        favorite: r.get::<_, i64>(13)? != 0,
        source: r.get(14)?,
        updated_at: r.get(15)?,
        viewed_at: r.get(16)?,
    })
}

const ROW_COLS: &str = "id, white, black, white_elo, black_elo, result, date, event, site, eco, opening, time_control, ply_count, favorite, source, updated_at, viewed_at";

/// WHERE clause and arguments for a game filter (shared by the list and export).
fn game_filter(q: &GameQuery) -> (String, Vec<Box<dyn ToSql>>) {
    let mut where_: Vec<String> = vec![];
    let mut args: Vec<Box<dyn ToSql>> = vec![];
    if let Some(t) = q.text.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        where_.push(
            "(white LIKE ? ESCAPE '\\' OR black LIKE ? ESCAPE '\\' OR event LIKE ? ESCAPE '\\' OR site LIKE ? ESCAPE '\\' OR opening LIKE ? ESCAPE '\\')".into(),
        );
        let like = format!("%{}%", t.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
        for _ in 0..5 {
            args.push(Box::new(like.clone()));
        }
    }
    if let Some(p) = q.player.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        where_.push("(white = ? COLLATE NOCASE OR black = ? COLLATE NOCASE)".into());
        args.push(Box::new(p.to_string()));
        args.push(Box::new(p.to_string()));
    }
    if let Some(r) = q.result.as_ref().filter(|s| !s.is_empty()) {
        where_.push("result = ?".into());
        args.push(Box::new(r.clone()));
    }
    if let Some(e) = q.eco.as_ref().filter(|s| !s.is_empty()) {
        where_.push("eco LIKE ?".into());
        args.push(Box::new(format!("{}%", e)));
    }
    if let Some(d) = q.date_from.as_ref().filter(|s| !s.is_empty()) {
        where_.push("date >= ?".into());
        args.push(Box::new(d.clone()));
    }
    if let Some(d) = q.date_to.as_ref().filter(|s| !s.is_empty()) {
        where_.push("date <= ?".into());
        args.push(Box::new(d.clone()));
    }
    if q.favorites.unwrap_or(false) {
        where_.push("favorite = 1".into());
    }
    if let Some(c) = q.collection_id {
        where_.push("collection_id = ?".into());
        args.push(Box::new(c));
    }
    if let Some(m) = q.moves_prefix.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        where_.push("(moves = ? OR moves LIKE ?)".into());
        args.push(Box::new(m.to_string()));
        args.push(Box::new(format!("{} %", m)));
    }
    if let Some(ph) = q.position_hash {
        where_.push("id IN (SELECT game_id FROM positions WHERE hash = ?)".into());
        args.push(Box::new(ph));
    }
    let wsql = if where_.is_empty() { String::new() } else { format!("WHERE {}", where_.join(" AND ")) };
    (wsql, args)
}

fn game_order(q: &GameQuery) -> String {
    let sort = match q.sort.as_deref() {
        Some("white") => "white COLLATE NOCASE",
        Some("black") => "black COLLATE NOCASE",
        Some("date") => "date",
        Some("eco") => "eco",
        Some("result") => "result",
        Some("viewed") => "viewed_at",
        Some("moves") => "ply_count",
        _ => "updated_at",
    };
    let dir = if q.desc.unwrap_or(true) { "DESC" } else { "ASC" };
    format!("{sort} {dir}, id {dir}")
}

pub fn query_games(conn: &Connection, q: &GameQuery) -> Result<GamePage, String> {
    let (wsql, args) = game_filter(q);
    let total: i64 = conn
        .query_row(&format!("SELECT COUNT(*) FROM games {wsql}"), params_from_iter(args.iter()), |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let limit = q.limit.unwrap_or(100).clamp(1, 1000);
    let offset = q.offset.unwrap_or(0).max(0);
    let order = game_order(q);
    let sql = format!("SELECT {ROW_COLS} FROM games {wsql} ORDER BY {order} LIMIT {limit} OFFSET {offset}");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params_from_iter(args.iter()), row_to_game)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(GamePage { total, rows })
}

/// Write every game matching the filter, in list order, to a PGN file.
/// Writes to a temporary file and renames it at the end, so a failed export
/// never leaves a truncated file. An existing file is replaced only when
/// overwrite is set (the save dialog has already asked the user).
pub fn export_pgn(conn: &Connection, q: &GameQuery, out: &Path, overwrite: bool) -> Result<u64, String> {
    use std::io::Write;
    if out.exists() && !overwrite {
        return Err(format!("{} already exists", out.display()));
    }
    let (wsql, args) = game_filter(q);
    let order = game_order(q);
    let mut stmt = conn
        .prepare(&format!("SELECT pgn FROM games {wsql} ORDER BY {order}"))
        .map_err(|e| e.to_string())?;
    let tmp = out.with_extension("pgn.part");
    let mut w = std::io::BufWriter::new(std::fs::File::create(&tmp).map_err(|e| e.to_string())?);
    let mut n = 0u64;
    let res = (|| {
        let mut rows = stmt.query(params_from_iter(args.iter())).map_err(|e| e.to_string())?;
        while let Some(r) = rows.next().map_err(|e| e.to_string())? {
            let pgn: String = r.get(0).map_err(|e| e.to_string())?;
            w.write_all(pgn.trim_end().as_bytes()).map_err(|e| e.to_string())?;
            w.write_all(b"\n\n").map_err(|e| e.to_string())?;
            n += 1;
        }
        w.flush().map_err(|e| e.to_string())
    })();
    drop(w);
    match res {
        Ok(()) => {
            std::fs::rename(&tmp, out).map_err(|e| e.to_string())?;
            Ok(n)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

pub fn get_pgn(conn: &Connection, id: i64) -> Result<String, String> {
    conn.execute("UPDATE games SET viewed_at=?1 WHERE id=?2", params![now(), id]).map_err(|e| e.to_string())?;
    conn.query_row("SELECT pgn FROM games WHERE id=?1", params![id], |r| r.get(0)).map_err(|e| e.to_string())
}

pub fn delete_games(conn: &Connection, ids: &[i64]) -> Result<usize, String> {
    let mut n = 0;
    for id in ids {
        n += conn.execute("DELETE FROM games WHERE id=?1", params![id]).map_err(|e| e.to_string())?;
    }
    Ok(n)
}

pub fn set_favorite(conn: &Connection, id: i64, fav: bool) -> Result<(), String> {
    conn.execute("UPDATE games SET favorite=?1 WHERE id=?2", params![fav as i64, id]).map_err(|e| e.to_string())?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Bulk import

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportOptions {
    #[serde(default)]
    pub skip_duplicates: bool,
    #[serde(default)]
    pub collection_id: Option<i64>,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub inserted: usize,
    pub duplicates: usize,
    pub ms: u64,
}

/// Insert a batch of parsed games in one transaction.
pub fn import_batch(conn: &mut Connection, games: &[SaveGame], opts: &ImportOptions) -> Result<ImportResult, String> {
    let started = std::time::Instant::now();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut out = ImportResult::default();
    {
        let mut dup = tx.prepare_cached("SELECT id FROM games WHERE hash=?1 LIMIT 1").map_err(|e| e.to_string())?;
        let mut dup_src = tx
            .prepare_cached("SELECT id FROM games WHERE source=?1 AND source_id=?2 LIMIT 1")
            .map_err(|e| e.to_string())?;
        let mut ins = tx
            .prepare_cached(
                "INSERT INTO games(white, black, white_elo, black_elo, result, date, event, site, round, eco, opening,
                 time_control, variant, ply_count, moves, pgn, hash, source, source_id, collection_id, created_at, updated_at)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?21)",
            )
            .map_err(|e| e.to_string())?;
        let ts = now();
        for g in games {
            let hm = &g.headers;
            let hash = content_hash(hm, &g.moves);
            let source = g.source.as_deref().or(opts.source.as_deref()).unwrap_or("import");
            if opts.skip_duplicates {
                let mut exists: Option<i64> = dup.query_row(params![hash], |r| r.get(0)).optional().map_err(|e| e.to_string())?;
                if exists.is_none() {
                    if let Some(sid) = &g.source_id {
                        exists = dup_src.query_row(params![source, sid], |r| r.get(0)).optional().map_err(|e| e.to_string())?;
                    }
                }
                if exists.is_some() {
                    out.duplicates += 1;
                    continue;
                }
            }
            let result = hm.get("Result").map(|s| s.as_str()).unwrap_or("*");
            let variant = {
                let v = h(hm, "Variant").to_lowercase();
                if v.contains("960") || v.contains("fischer") { "chess960" } else { "standard" }
            };
            ins.execute(params![
                h(hm, "White"), h(hm, "Black"), elo(hm, "WhiteElo"), elo(hm, "BlackElo"), result, h(hm, "Date"),
                h(hm, "Event"), h(hm, "Site"), h(hm, "Round"), h(hm, "ECO"), h(hm, "Opening"), h(hm, "TimeControl"),
                variant, g.ply_count, g.moves, g.pgn, hash, source, g.source_id, opts.collection_id, ts
            ])
            .map_err(|e| e.to_string())?;
            let id = tx.last_insert_rowid();
            if let Some(p) = &g.positions {
                insert_positions(&tx, id, p, &g.moves, result)?;
            }
            out.inserted += 1;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    out.ms = started.elapsed().as_millis() as u64;
    Ok(out)
}

/// Start a bulk import: drop the hash index so rows are plain appends.
pub fn begin_bulk(conn: &Connection) -> Result<(), String> {
    // idx_games_hash stays: duplicate detection needs it during the import.
    conn.execute_batch(
        "DROP INDEX IF EXISTS idx_positions_hash;
         DROP INDEX IF EXISTS idx_games_white;
         DROP INDEX IF EXISTS idx_games_black;
         DROP INDEX IF EXISTS idx_games_date;
         DROP INDEX IF EXISTS idx_games_eco;",
    )
    .map_err(|e| e.to_string())
}

/// Finish a bulk import: rebuild the hash index in one sort and checkpoint the WAL.
/// Also run on open, so an interrupted import can never leave the index missing.
pub fn end_bulk(conn: &Connection) -> Result<u64, String> {
    let started = std::time::Instant::now();
    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_positions_hash ON positions(hash, next, res, game_id);
         CREATE INDEX IF NOT EXISTS idx_games_white ON games(white COLLATE NOCASE);
         CREATE INDEX IF NOT EXISTS idx_games_black ON games(black COLLATE NOCASE);
         CREATE INDEX IF NOT EXISTS idx_games_date ON games(date);
         CREATE INDEX IF NOT EXISTS idx_games_eco ON games(eco);
         PRAGMA wal_checkpoint(TRUNCATE);",
    )
    .map_err(|e| e.to_string())?;
    Ok(started.elapsed().as_millis() as u64)
}

// ---------------------------------------------------------------------------
// Reindex: games saved before the position index existed

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PgnRow {
    pub id: i64,
    pub pgn: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamePositions {
    pub id: i64,
    pub positions: Vec<i64>,
}

pub fn unindexed_count(conn: &Connection) -> Result<i64, String> {
    conn.query_row(
        "SELECT COUNT(*) FROM games g WHERE NOT EXISTS (SELECT 1 FROM positions p WHERE p.game_id = g.id)",
        [],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

pub fn unindexed_games(conn: &Connection, after_id: i64, limit: i64) -> Result<Vec<PgnRow>, String> {
    let mut stmt = conn
        .prepare_cached(
            "SELECT id, pgn FROM games g WHERE id > ?1 AND NOT EXISTS (SELECT 1 FROM positions p WHERE p.game_id = g.id)
             ORDER BY id LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![after_id, limit.clamp(1, 5000)], |r| Ok(PgnRow { id: r.get(0)?, pgn: r.get(1)? }))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn set_positions(conn: &mut Connection, items: &[GamePositions]) -> Result<usize, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut n = 0;
    {
        let mut get = tx.prepare_cached("SELECT moves, result FROM games WHERE id=?1").map_err(|e| e.to_string())?;
        for it in items {
            let row: Option<(String, String)> = get.query_row(params![it.id], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(|e| e.to_string())?;
            if let Some((moves, result)) = row {
                tx.execute("DELETE FROM positions WHERE game_id=?1", params![it.id]).map_err(|e| e.to_string())?;
                insert_positions(&tx, it.id, &it.positions, &moves, &result)?;
                n += 1;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(n)
}

// ---------------------------------------------------------------------------
// Opening explorer

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplorerMove {
    /// UCI move, or None for games that ended in this position.
    pub uci: Option<String>,
    pub games: i64,
    pub white: i64,
    pub draws: i64,
    pub black: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplorerResult {
    pub total: i64,
    pub moves: Vec<ExplorerMove>,
    pub ms: u64,
}

pub fn explore(conn: &Connection, hash: i64) -> Result<ExplorerResult, String> {
    let started = std::time::Instant::now();
    let mut stmt = conn
        .prepare_cached(
            "SELECT next, COUNT(DISTINCT game_id), SUM(res = 1), SUM(res = 0), SUM(res = -1)
             FROM positions WHERE hash = ?1 GROUP BY next ORDER BY 2 DESC",
        )
        .map_err(|e| e.to_string())?;
    let moves = stmt
        .query_map(params![hash], |r| {
            Ok(ExplorerMove {
                uci: r.get(0)?,
                games: r.get(1)?,
                white: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                draws: r.get::<_, Option<i64>>(3)?.unwrap_or(0),
                black: r.get::<_, Option<i64>>(4)?.unwrap_or(0),
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let total = moves.iter().map(|m| m.games).sum();
    Ok(ExplorerResult { total, moves, ms: started.elapsed().as_millis() as u64 })
}

// ---------------------------------------------------------------------------
// Collections, statistics, maintenance

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub games: i64,
}

pub fn list_collections(conn: &Connection) -> Result<Vec<Collection>, String> {
    let mut stmt = conn
        .prepare("SELECT c.id, c.name, (SELECT COUNT(*) FROM games g WHERE g.collection_id = c.id) FROM collections c ORDER BY c.name COLLATE NOCASE")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok(Collection { id: r.get(0)?, name: r.get(1)?, games: r.get(2)? }))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn create_collection(conn: &Connection, name: &str) -> Result<i64, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Collection name is empty".into());
    }
    conn.execute("INSERT INTO collections(name, created_at) VALUES(?1, ?2)", params![name, now()]).map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

pub fn rename_collection(conn: &Connection, id: i64, name: &str) -> Result<(), String> {
    conn.execute("UPDATE collections SET name=?1 WHERE id=?2", params![name.trim(), id]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Deletes the collection only; its games stay in the database (collection_id becomes NULL).
pub fn delete_collection(conn: &Connection, id: i64) -> Result<(), String> {
    conn.execute("DELETE FROM collections WHERE id=?1", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn set_collection(conn: &mut Connection, ids: &[i64], collection: Option<i64>) -> Result<usize, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut n = 0;
    {
        let mut stmt = tx.prepare_cached("UPDATE games SET collection_id=?1 WHERE id=?2").map_err(|e| e.to_string())?;
        for id in ids {
            n += stmt.execute(params![collection, id]).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(n)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbStats {
    pub games: i64,
    pub positions: i64,
    pub file_bytes: u64,
    pub duplicates: i64,
}

pub fn stats(conn: &Connection, path: &Path) -> Result<DbStats, String> {
    let games: i64 = conn.query_row("SELECT COUNT(*) FROM games", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    let positions: i64 = conn.query_row("SELECT COUNT(*) FROM positions", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    let duplicates: i64 = conn
        .query_row("SELECT COUNT(*) - COUNT(DISTINCT hash) FROM games", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let file_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0)
        + std::fs::metadata(path.with_extension("db-wal")).map(|m| m.len()).unwrap_or(0);
    Ok(DbStats { games, positions, file_bytes, duplicates })
}

/// Delete all but the oldest copy of each duplicated game. Returns the number removed.
pub fn remove_duplicates(conn: &Connection) -> Result<usize, String> {
    conn.execute("DELETE FROM games WHERE id NOT IN (SELECT MIN(id) FROM games GROUP BY hash)", [])
        .map_err(|e| e.to_string())
}

/// Consistent copy of the database (works while it is open).
pub fn backup(conn: &Connection, dest: &Path) -> Result<(), String> {
    if dest.exists() {
        return Err(format!("{} already exists", dest.display()));
    }
    conn.execute("VACUUM INTO ?1", params![dest.to_string_lossy()]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Copy every game (and its indexed positions) from another Chessfuly database,
/// skipping games already present (same content hash).
pub fn merge_from(conn: &mut Connection, other: &Path) -> Result<ImportResult, String> {
    let started = std::time::Instant::now();
    // Make sure the other file is a Chessfuly database at the current schema.
    drop(open(other)?);
    conn.execute("ATTACH DATABASE ?1 AS other", params![other.to_string_lossy()]).map_err(|e| e.to_string())?;
    let result = (|| -> Result<ImportResult, String> {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let mut inserted = 0usize;
        let mut duplicates = 0usize;
        {
            let mut src = tx.prepare("SELECT id, hash FROM other.games ORDER BY id").map_err(|e| e.to_string())?;
            let rows = src
                .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            let mut exists = tx.prepare_cached("SELECT 1 FROM main.games WHERE hash=?1 LIMIT 1").map_err(|e| e.to_string())?;
            let mut copy = tx
                .prepare_cached(
                    "INSERT INTO main.games(white, black, white_elo, black_elo, result, date, event, site, round, eco, opening,
                        time_control, variant, ply_count, moves, pgn, hash, source, source_id, favorite, created_at, updated_at)
                     SELECT white, black, white_elo, black_elo, result, date, event, site, round, eco, opening, time_control,
                        variant, ply_count, moves, pgn, hash, source, source_id, favorite, created_at, updated_at
                     FROM other.games WHERE id=?1",
                )
                .map_err(|e| e.to_string())?;
            let mut copy_pos = tx
                .prepare_cached(
                    "INSERT OR IGNORE INTO main.positions(hash, game_id, ply, next, res)
                     SELECT hash, ?2, ply, next, res FROM other.positions WHERE game_id=?1",
                )
                .map_err(|e| e.to_string())?;
            for (old_id, hash) in rows {
                if exists.exists(params![hash]).map_err(|e| e.to_string())? {
                    duplicates += 1;
                    continue;
                }
                copy.execute(params![old_id]).map_err(|e| e.to_string())?;
                let new_id = tx.last_insert_rowid();
                copy_pos.execute(params![old_id, new_id]).map_err(|e| e.to_string())?;
                inserted += 1;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(ImportResult { inserted, duplicates, ms: started.elapsed().as_millis() as u64 })
    })();
    let _ = conn.execute("DETACH DATABASE other", []);
    result
}

#[derive(Default)]
pub struct DbManager {
    pub conns: Mutex<HashMap<PathBuf, Arc<Mutex<Connection>>>>,
}

impl DbManager {
    pub fn get(&self, path: &Path) -> Result<Arc<Mutex<Connection>>, String> {
        let mut conns = self.conns.lock();
        if let Some(c) = conns.get(path) {
            return Ok(c.clone());
        }
        let c = Arc::new(Mutex::new(open(path)?));
        conns.insert(path.to_path_buf(), c.clone());
        Ok(c)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(white: &str, moves: &str) -> SaveGame {
        let mut headers = HashMap::new();
        headers.insert("White".into(), white.into());
        headers.insert("Black".into(), "Opponent".into());
        headers.insert("Result".into(), "1-0".into());
        headers.insert("Date".into(), "2024.01.01".into());
        headers.insert("ECO".into(), "C20".into());
        SaveGame { id: None, headers, pgn: format!("1. e4 e5 1-0"), moves: moves.into(), ply_count: 2, source: None, source_id: None, positions: None }
    }

    #[test]
    fn save_query_dedupe() {
        let dir = std::env::temp_dir().join(format!("chessfuly-test-{}", now()));
        let path = dir.join("t.chessfuly.db");
        let conn = open(&path).unwrap();
        let a = save_game(&conn, &sample("Alice", "e2e4 e7e5")).unwrap();
        assert!(a.duplicate_of.is_none());
        let b = save_game(&conn, &sample("Alice", "e2e4 e7e5")).unwrap();
        assert_eq!(b.duplicate_of, Some(a.id));
        save_game(&conn, &sample("Bob", "d2d4 d7d5")).unwrap();
        let page = query_games(&conn, &GameQuery { text: Some("ali".into()), ..Default::default() }).unwrap();
        assert_eq!(page.total, 2);
        let page = query_games(&conn, &GameQuery { moves_prefix: Some("d2d4".into()), ..Default::default() }).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.rows[0].white, "Bob");
        assert_eq!(get_pgn(&conn, a.id).unwrap(), "1. e4 e5 1-0");
        set_favorite(&conn, a.id, true).unwrap();
        let page = query_games(&conn, &GameQuery { favorites: Some(true), ..Default::default() }).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(delete_games(&conn, &[a.id, b.id]).unwrap(), 2);
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    fn with_positions(white: &str, result: &str, moves: &str, hashes: &[i64]) -> SaveGame {
        let mut g = sample(white, moves);
        g.headers.insert("Result".into(), result.into());
        g.ply_count = moves.split_whitespace().count() as i64;
        g.positions = Some(hashes.to_vec());
        g
    }

    fn temp_db(tag: &str) -> (PathBuf, Connection) {
        let dir = std::env::temp_dir().join(format!("chessfuly-test-{tag}-{}-{:?}", now(), std::thread::current().id()));
        let path = dir.join("t.chessfuly.db");
        let conn = open(&path).unwrap();
        (path, conn)
    }

    #[test]
    fn import_explore_merge_backup() {
        let (path, mut conn) = temp_db("import");
        // Hashes are opaque to the backend: 1 = start, 2 = after e4, 3 = after d4, 4 = after e4 e5.
        let games = vec![
            with_positions("A", "1-0", "e2e4 e7e5", &[1, 2, 4]),
            with_positions("B", "0-1", "e2e4 c7c5", &[1, 2, 5]),
            with_positions("C", "1/2-1/2", "d2d4", &[1, 3]),
            with_positions("A", "1-0", "e2e4 e7e5", &[1, 2, 4]), // duplicate of the first
        ];
        let opts = ImportOptions { skip_duplicates: true, collection_id: None, source: Some("pgn".into()) };
        let r = import_batch(&mut conn, &games, &opts).unwrap();
        assert_eq!((r.inserted, r.duplicates), (3, 1));

        let ex = explore(&conn, 1).unwrap();
        assert_eq!(ex.total, 3);
        let e4 = ex.moves.iter().find(|m| m.uci.as_deref() == Some("e2e4")).unwrap();
        assert_eq!((e4.games, e4.white, e4.draws, e4.black), (2, 1, 0, 1));
        let d4 = ex.moves.iter().find(|m| m.uci.as_deref() == Some("d2d4")).unwrap();
        assert_eq!((d4.games, d4.draws), (1, 1));
        // A position where the game ended is reported with no next move.
        let end = explore(&conn, 3).unwrap();
        assert_eq!(end.moves.len(), 1);
        assert!(end.moves[0].uci.is_none());

        let page = query_games(&conn, &GameQuery { position_hash: Some(2), ..Default::default() }).unwrap();
        assert_eq!(page.total, 2);

        // Collections
        let c = create_collection(&conn, "Repertoire").unwrap();
        let ids: Vec<i64> = page.rows.iter().map(|r| r.id).collect();
        assert_eq!(set_collection(&mut conn, &ids, Some(c)).unwrap(), 2);
        assert_eq!(list_collections(&conn).unwrap()[0].games, 2);
        delete_collection(&conn, c).unwrap();
        assert_eq!(query_games(&conn, &GameQuery::default()).unwrap().total, 3, "deleting a collection keeps its games");

        // Deleting a game removes its index rows.
        delete_games(&conn, &[ids[0]]).unwrap();
        assert_eq!(stats(&conn, &path).unwrap().games, 2);
        let s = stats(&conn, &path).unwrap();
        assert!(s.positions >= 4 && s.positions <= 5, "positions {}", s.positions);

        // Backup, then merge the backup into a fresh database plus one overlapping game.
        let bak = path.with_file_name("backup.chessfuly.db");
        backup(&conn, &bak).unwrap();
        assert!(backup(&conn, &bak).is_err(), "backup never overwrites");
        let (path2, mut other) = temp_db("merge");
        import_batch(&mut other, &[with_positions("C", "1/2-1/2", "d2d4", &[1, 3])], &opts).unwrap();
        let m = merge_from(&mut other, &bak).unwrap();
        assert_eq!((m.inserted, m.duplicates), (1, 1));
        assert_eq!(explore(&other, 1).unwrap().total, 2);
        drop(conn);
        drop(other);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
        let _ = std::fs::remove_dir_all(path2.parent().unwrap());
    }

    /// Insert throughput benchmark: `cargo test --release bench_import -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn bench_import() {
        let (path, mut conn) = temp_db("bench");
        let mut seed: u64 = 1;
        let mut rnd = move || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed >> 12) as i64
        };
        let opts = ImportOptions { skip_duplicates: true, collection_id: None, source: Some("bench".into()) };
        let started = std::time::Instant::now();
        begin_bulk(&conn).unwrap();
        let total = 100_000;
        let batch = 250;
        for b in 0..total / batch {
            let games: Vec<SaveGame> = (0..batch)
                .map(|i| {
                    // Openings share the first plies, like real games.
                    let hashes: Vec<i64> = (0..61).map(|ply| if ply < 4 { ply as i64 + 1 } else { rnd() }).collect();
                    let mut g = with_positions(&format!("P{}", b * batch + i), "1-0", &"e2e4 e7e5 ".repeat(40), &hashes);
                    g.pgn = "x".repeat(900);
                    g
                })
                .collect();
            import_batch(&mut conn, &games, &opts).unwrap();
            if (b + 1) % 80 == 0 {
                let n = (b + 1) * batch;
                eprintln!("{n} games: {:.0} games/s", n as f64 / started.elapsed().as_secs_f64());
            }
        }
        let ins = started.elapsed().as_secs_f64();
        let idx_ms = end_bulk(&conn).unwrap();
        let t = started.elapsed().as_secs_f64();
        eprintln!("inserts {ins:.1} s, index build {idx_ms} ms");
        eprintln!("TOTAL {total} games in {t:.1} s = {:.0} games/s", total as f64 / t);
        let ex = std::time::Instant::now();
        let r = explore(&conn, 1).unwrap();
        eprintln!("explore(start) over {} games: {} ms", r.total, ex.elapsed().as_millis());
        drop(conn);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn reindex_and_bulk_mode() {
        let (path, mut conn) = temp_db("reindex");
        // Saved without positions (as before the index existed).
        let a = save_game(&conn, &sample("Old", "e2e4 e7e5")).unwrap();
        assert_eq!(unindexed_count(&conn).unwrap(), 1);
        let rows = unindexed_games(&conn, 0, 10).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, a.id);
        assert_eq!(set_positions(&mut conn, &[GamePositions { id: a.id, positions: vec![1, 2, 4] }]).unwrap(), 1);
        assert_eq!(unindexed_count(&conn).unwrap(), 0);
        assert_eq!(explore(&conn, 1).unwrap().moves[0].uci.as_deref(), Some("e2e4"));
        // Bulk mode drops and restores the secondary indexes; queries work either way.
        begin_bulk(&conn).unwrap();
        assert_eq!(explore(&conn, 2).unwrap().total, 1);
        end_bulk(&conn).unwrap();
        let idx: i64 = conn
            .query_row("SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name IN ('idx_positions_hash','idx_games_white')", [], |r| r.get(0))
            .unwrap();
        assert_eq!(idx, 2);
        // Reopening also restores indexes dropped by an interrupted bulk import.
        begin_bulk(&conn).unwrap();
        drop(conn);
        let conn = open(&path).unwrap();
        let idx: i64 = conn.query_row("SELECT COUNT(*) FROM sqlite_master WHERE name='idx_positions_hash'", [], |r| r.get(0)).unwrap();
        assert_eq!(idx, 1);
        drop(conn);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn export_and_like_escaping() {
        let (path, conn) = temp_db("export");
        save_game(&conn, &sample("Ann_A", "e2e4 e7e5")).unwrap();
        save_game(&conn, &sample("AnnBA", "d2d4 d7d5")).unwrap();
        let q = |text: &str| GameQuery { text: Some(text.into()), ..Default::default() };
        // '_' is literal, not a single-character wildcard.
        assert_eq!(query_games(&conn, &q("Ann_")).unwrap().total, 1);
        assert_eq!(query_games(&conn, &q("Ann")).unwrap().total, 2);
        let out = path.parent().unwrap().join("out.pgn");
        assert_eq!(export_pgn(&conn, &GameQuery::default(), &out, false).unwrap(), 2);
        let text = std::fs::read_to_string(&out).unwrap();
        assert_eq!(text.lines().filter(|l| !l.is_empty()).count(), 2);
        assert!(text.ends_with("1-0\n\n"));
        assert!(export_pgn(&conn, &GameQuery::default(), &out, false).is_err(), "no silent overwrite");
        assert_eq!(export_pgn(&conn, &q("Ann_"), &out, true).unwrap(), 1);
        drop(conn);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn remove_duplicate_games() {
        let (path, conn) = temp_db("dupes");
        for _ in 0..3 {
            save_game(&conn, &sample("Same", "e2e4")).unwrap();
        }
        assert_eq!(stats(&conn, &path).unwrap().duplicates, 2);
        assert_eq!(remove_duplicates(&conn).unwrap(), 2);
        assert_eq!(stats(&conn, &path).unwrap().games, 1);
        drop(conn);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
