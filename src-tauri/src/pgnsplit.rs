//! Streaming PGN splitter: reads a file of any size in chunks and cuts it into
//! raw game texts without parsing moves. Same rule as `splitGames` in
//! src/db/prepare.ts: a tag line (`[` at line start, outside a `{}` comment)
//! that follows movetext starts a new game.

use serde::Serialize;
use std::io::{Read, Seek, SeekFrom};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamesChunk {
    pub games: Vec<String>,
    /// Byte offset where the next call should start (the first unreturned game).
    pub next_offset: u64,
    pub size: u64,
    pub done: bool,
}

fn decode(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(s) => s.to_string(),
        // Older PGN files are often Latin-1 / Windows-1252.
        Err(_) => bytes.iter().map(|&b| b as char).collect(),
    }
}

/// Split `buf` into games. Returns (game byte ranges, start of the incomplete tail).
/// When `final_` is true the tail is returned as a game too.
pub fn split(buf: &[u8], final_: bool) -> (Vec<(usize, usize)>, usize) {
    let mut games = vec![];
    let mut start = 0usize;
    let mut seen_moves = false;
    let mut in_comment = false;
    let mut line_start = 0usize;
    let n = buf.len();
    while line_start < n {
        let line_end = buf[line_start..].iter().position(|&b| b == b'\n').map(|p| line_start + p).unwrap_or(n);
        let mut i = line_start;
        // Skip blanks and a UTF-8 BOM.
        while i < line_end {
            match buf[i] {
                b' ' | b'\t' | b'\r' => i += 1,
                0xEF if buf[i..].starts_with(&[0xEF, 0xBB, 0xBF]) => i += 3,
                _ => break,
            }
        }
        if !in_comment && i < line_end && buf[i] == b'[' && seen_moves {
            games.push((start, line_start));
            start = line_start;
            seen_moves = false;
        }
        if i < line_end && !(buf[i] == b'[' && !in_comment) && buf[i] != b'%' {
            for &c in &buf[i..line_end] {
                if in_comment {
                    if c == b'}' {
                        in_comment = false;
                    }
                } else if c == b'{' {
                    in_comment = true;
                } else if c == b';' {
                    break;
                } else if !matches!(c, b' ' | b'\t' | b'\r') {
                    seen_moves = true;
                }
            }
        }
        line_start = line_end + 1;
    }
    if final_ {
        if buf[start..].iter().any(|b| !b.is_ascii_whitespace()) {
            games.push((start, n));
        }
        return (games, n);
    }
    (games, start)
}

/// Read complete games starting at `offset`, about `max_bytes` at a time.
pub fn read_games(path: &str, offset: u64, max_bytes: u64) -> Result<GamesChunk, String> {
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    if offset >= size {
        return Ok(GamesChunk { games: vec![], next_offset: size, size, done: true });
    }
    let mut want = max_bytes.clamp(64 * 1024, 64 * 1024 * 1024);
    loop {
        let len = want.min(size - offset) as usize;
        f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; len];
        f.read_exact(&mut buf).map_err(|e| e.to_string())?;
        let at_end = offset + len as u64 >= size;
        // Only look at whole lines unless this is the end of the file.
        let usable = if at_end { len } else { buf.iter().rposition(|&b| b == b'\n').map(|p| p + 1).unwrap_or(0) };
        let (ranges, tail) = split(&buf[..usable], at_end);
        if ranges.is_empty() && !at_end {
            // One game is larger than the chunk: read more.
            if want >= 512 * 1024 * 1024 {
                return Err("A single game is larger than 512 MB; the file is probably not PGN".into());
            }
            want *= 2;
            continue;
        }
        let games = ranges.iter().map(|&(a, b)| decode(&buf[a..b])).collect();
        let next = offset + tail as u64;
        return Ok(GamesChunk { games, next_offset: next, size, done: at_end });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TWO: &str = "[Event \"One\"]\n[White \"A\"]\n\n1. e4 {note\n[%clk 0:01] still comment} e5 1-0\n\n[Event \"Two\"]\n\n1. d4 d5 0-1\n";

    #[test]
    fn splits_like_the_frontend() {
        let (g, tail) = split(TWO.as_bytes(), true);
        assert_eq!(g.len(), 2);
        assert_eq!(tail, TWO.len());
        assert!(TWO[g[0].0..g[0].1].contains("still comment"));
        assert!(TWO[g[1].0..g[1].1].starts_with("[Event \"Two\"]"));
    }

    #[test]
    fn streams_a_file_in_small_chunks() {
        let dir = std::env::temp_dir().join(format!("chessfuly-split-{:?}", std::thread::current().id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("many.pgn");
        let mut text = String::from("\u{FEFF}");
        for i in 0..5000 {
            text.push_str(&format!("[Event \"G{i}\"]\n[White \"Ünïcode\"]\n\n1. e4 e5 2. Nf3 Nc6 {{c}} 1/2-1/2\n\n"));
        }
        std::fs::write(&path, &text).unwrap();
        let p = path.to_string_lossy().to_string();
        let mut offset = 0;
        let mut all = vec![];
        loop {
            let c = read_games(&p, offset, 64 * 1024).unwrap();
            all.extend(c.games);
            offset = c.next_offset;
            if c.done {
                break;
            }
        }
        assert_eq!(all.len(), 5000);
        assert!(all[4999].contains("G4999"));
        assert!(all[0].contains("Ünïcode"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn latin1_fallback() {
        assert_eq!(decode(&[b'K', 0xF6, b'n']), "Kön");
    }
}
