//! UCI protocol parsing (engine -> GUI lines).

use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PvLine {
    pub multipv: u32,
    pub depth: u32,
    pub seldepth: Option<u32>,
    /// Centipawns from the side to move's point of view (raw UCI).
    pub cp: Option<i32>,
    /// Mate in N moves from the side to move's point of view (raw UCI).
    pub mate: Option<i32>,
    /// "lower" / "upper" when the score is a bound (fail-high / fail-low).
    pub bound: Option<String>,
    /// Win/draw/loss in permille, side to move's point of view.
    pub wdl: Option<[u32; 3]>,
    pub nodes: Option<u64>,
    pub nps: Option<u64>,
    pub time_ms: Option<u64>,
    pub hashfull: Option<u32>,
    pub tbhits: Option<u64>,
    pub pv: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UciOption {
    pub name: String,
    pub kind: String,
    pub default: Option<String>,
    pub min: Option<i64>,
    pub max: Option<i64>,
    pub vars: Vec<String>,
}

/// Parse an `info ...` line that carries a principal variation. Returns None for
/// lines without a PV (currmove updates, `info string`, ...).
pub fn parse_info(line: &str) -> Option<PvLine> {
    let mut it = line.split_ascii_whitespace();
    if it.next()? != "info" {
        return None;
    }
    let mut out = PvLine { multipv: 1, ..Default::default() };
    let mut has_pv = false;
    let mut has_score = false;
    while let Some(tok) = it.next() {
        match tok {
            "depth" => out.depth = it.next()?.parse().ok()?,
            "seldepth" => out.seldepth = it.next().and_then(|v| v.parse().ok()),
            "multipv" => out.multipv = it.next()?.parse().ok()?,
            "score" => {
                // score cp <x> [lowerbound|upperbound] | score mate <y>
                match it.next()? {
                    "cp" => out.cp = it.next().and_then(|v| v.parse().ok()),
                    "mate" => out.mate = it.next().and_then(|v| v.parse().ok()),
                    _ => {}
                }
                has_score = true;
            }
            "lowerbound" => out.bound = Some("lower".into()),
            "upperbound" => out.bound = Some("upper".into()),
            "wdl" => {
                let w = it.next().and_then(|v| v.parse().ok());
                let d = it.next().and_then(|v| v.parse().ok());
                let l = it.next().and_then(|v| v.parse().ok());
                if let (Some(w), Some(d), Some(l)) = (w, d, l) {
                    out.wdl = Some([w, d, l]);
                }
            }
            "nodes" => out.nodes = it.next().and_then(|v| v.parse().ok()),
            "nps" => out.nps = it.next().and_then(|v| v.parse().ok()),
            "time" => out.time_ms = it.next().and_then(|v| v.parse().ok()),
            "hashfull" => out.hashfull = it.next().and_then(|v| v.parse().ok()),
            "tbhits" => out.tbhits = it.next().and_then(|v| v.parse().ok()),
            "string" => return None,
            "currmove" | "currmovenumber" | "refutation" | "currline" | "cpuload" => {
                // Not a PV line; still skip the value.
                if !has_pv {
                    return None;
                }
            }
            "pv" => {
                out.pv = it.by_ref().map(|s| s.to_string()).collect();
                has_pv = !out.pv.is_empty();
                break;
            }
            _ => {}
        }
    }
    if has_pv && has_score {
        Some(out)
    } else {
        None
    }
}

/// Parse `option name <name with spaces> type <t> [default <x>] [min <a>] [max <b>] [var <v>]*`.
pub fn parse_option(line: &str) -> Option<UciOption> {
    let rest = line.strip_prefix("option name ")?;
    let type_idx = rest.find(" type ")?;
    let name = rest[..type_idx].trim().to_string();
    let mut tail = rest[type_idx + 6..].split(' ').peekable();
    let kind = tail.next()?.to_string();
    let mut opt = UciOption { name, kind, default: None, min: None, max: None, vars: vec![] };
    let keywords = ["default", "min", "max", "var"];
    while let Some(tok) = tail.next() {
        let mut collect = || {
            let mut parts = vec![];
            while let Some(p) = tail.peek() {
                if keywords.contains(p) {
                    break;
                }
                parts.push(tail.next().unwrap().to_string());
            }
            parts.join(" ")
        };
        match tok {
            "default" => {
                let v = collect();
                opt.default = if v == "<empty>" { Some(String::new()) } else { Some(v) };
            }
            "min" => opt.min = collect().parse().ok(),
            "max" => opt.max = collect().parse().ok(),
            "var" => opt.vars.push(collect()),
            _ => {}
        }
    }
    Some(opt)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_stockfish_info() {
        let l = "info depth 24 seldepth 33 multipv 2 score cp -17 wdl 30 900 70 nodes 1234567 nps 2000000 hashfull 120 tbhits 0 time 617 pv e7e5 g1f3 b8c6";
        let p = parse_info(l).unwrap();
        assert_eq!(p.depth, 24);
        assert_eq!(p.multipv, 2);
        assert_eq!(p.cp, Some(-17));
        assert_eq!(p.wdl, Some([30, 900, 70]));
        assert_eq!(p.pv, vec!["e7e5", "g1f3", "b8c6"]);
        assert_eq!(p.time_ms, Some(617));
    }

    #[test]
    fn parses_mate_and_bounds() {
        let p = parse_info("info depth 10 score mate -3 upperbound nodes 10 pv h7h8").unwrap();
        assert_eq!(p.mate, Some(-3));
        assert_eq!(p.bound.as_deref(), Some("upper"));
    }

    #[test]
    fn ignores_non_pv_lines() {
        assert!(parse_info("info depth 5 currmove e2e4 currmovenumber 1").is_none());
        assert!(parse_info("info string NNUE evaluation using nn.nnue").is_none());
        assert!(parse_info("bestmove e2e4").is_none());
    }

    #[test]
    fn parses_options() {
        let o = parse_option("option name Threads type spin default 1 min 1 max 1024").unwrap();
        assert_eq!(o.name, "Threads");
        assert_eq!(o.min, Some(1));
        assert_eq!(o.max, Some(1024));
        let o = parse_option("option name SyzygyPath type string default <empty>").unwrap();
        assert_eq!(o.default.as_deref(), Some(""));
        let o = parse_option("option name Analysis Contempt type combo default Both var Off var White var Black var Both").unwrap();
        assert_eq!(o.name, "Analysis Contempt");
        assert_eq!(o.vars, vec!["Off", "White", "Black", "Both"]);
    }
}
