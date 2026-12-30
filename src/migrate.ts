/**
 * Carry stored preferences over from the app's previous name (Chessfull).
 *
 * Imported first by main.tsx, before any store reads localStorage. The desktop
 * backend copies the old data folders (including the webview's storage) on the
 * first start under the new name; this renames the keys and rewrites stored
 * paths that pointed into the old folders. Runs once.
 */
const OLD_PREFIX = "chessfull.";
const NEW_PREFIX = "chessfuly.";
const DONE = "chessfuly.migrated.v1";

export function migrateStorage(storage: Storage = localStorage) {
  try {
    if (storage.getItem(DONE)) return;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k?.startsWith(OLD_PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      const nk = NEW_PREFIX + k.slice(OLD_PREFIX.length);
      if (storage.getItem(nk) !== null) continue;
      const v = storage.getItem(k) ?? "";
      const nv = v
        .replaceAll("com.savigawd.chessfull", "com.savigawd.chessfuly")
        .replaceAll(".chessfull.db", ".chessfuly.db")
        .replaceAll('"pieceSet":"chessfull"', '"pieceSet":"chessfuly"');
      storage.setItem(nk, nv);
    }
    storage.setItem(DONE, String(Date.now()));
  } catch {
    // Storage unavailable: start with defaults.
  }
}

migrateStorage();
