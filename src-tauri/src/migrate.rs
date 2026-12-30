//! One-time carry-over of data from the app's previous name (Chessfull).
//!
//! The rename changed the bundle identifier, so Tauri now resolves new data
//! folders. On first start under the new name, copy the old folders across
//! (databases, settings stored by the webview, logs), skipping browser caches,
//! and rename `*.chessfull.db` files to `*.chessfuly.db`. The old folders are
//! left untouched so nothing is lost if the copy is interrupted.

use std::path::{Path, PathBuf};

const OLD_ID: &str = "com.savigawd.chessfull";
const NEW_ID: &str = "com.savigawd.chessfuly";
const SKIP_DIRS: &[&str] = &["Cache", "Code Cache", "GPUCache", "DawnCache", "GrShaderCache", "ShaderCache", "Crashpad"];

/// Roots that hold per-app folders (roaming and local application data).
fn roots() -> Vec<PathBuf> {
    ["APPDATA", "LOCALAPPDATA"]
        .iter()
        .filter_map(|v| std::env::var_os(v).map(PathBuf::from))
        .collect()
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<u64> {
    std::fs::create_dir_all(to)?;
    let mut n = 0;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let name = entry.file_name();
        let src = entry.path();
        let ty = entry.file_type()?;
        if ty.is_dir() {
            if SKIP_DIRS.iter().any(|s| name.to_string_lossy().eq_ignore_ascii_case(s)) {
                continue;
            }
            n += copy_dir(&src, &to.join(&name))?;
        } else if ty.is_file() {
            let dest_name = name.to_string_lossy().replace(".chessfull.db", ".chessfuly.db").replace("chessfull.", "chessfuly.");
            // Locked files (another instance running) are skipped rather than failing the whole copy.
            if std::fs::copy(&src, to.join(dest_name)).is_ok() {
                n += 1;
            }
        }
    }
    Ok(n)
}

/// Returns a log line per migrated folder.
pub fn carry_over() -> Vec<String> {
    let mut log = vec![];
    for root in roots() {
        let old = root.join(OLD_ID);
        let new = root.join(NEW_ID);
        if !old.is_dir() || new.exists() {
            continue;
        }
        let tmp = root.join(format!("{NEW_ID}.migrating"));
        let _ = std::fs::remove_dir_all(&tmp);
        match copy_dir(&old, &tmp).and_then(|n| std::fs::rename(&tmp, &new).map(|_| n)) {
            Ok(n) => log.push(format!("migrated {n} files from {} to {}", old.display(), new.display())),
            Err(e) => {
                let _ = std::fs::remove_dir_all(&tmp);
                log.push(format!("could not migrate {}: {e}", old.display()));
            }
        }
    }
    log
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_and_renames() {
        let base = std::env::temp_dir().join(format!("chessfuly-migrate-{:?}", std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&base);
        let old = base.join("old");
        std::fs::create_dir_all(old.join("databases")).unwrap();
        std::fs::create_dir_all(old.join("EBWebView").join("Cache")).unwrap();
        std::fs::write(old.join("databases").join("My Games.chessfull.db"), b"x").unwrap();
        std::fs::write(old.join("databases").join("My Games.chessfull.db-wal"), b"w").unwrap();
        std::fs::write(old.join("EBWebView").join("Cache").join("big"), b"c").unwrap();
        let new = base.join("new");
        let n = copy_dir(&old, &new).unwrap();
        assert_eq!(n, 2);
        assert!(new.join("databases").join("My Games.chessfuly.db").is_file());
        assert!(new.join("databases").join("My Games.chessfuly.db-wal").is_file());
        assert!(!new.join("EBWebView").join("Cache").exists());
        let _ = std::fs::remove_dir_all(&base);
    }
}
