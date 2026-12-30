// After `tauri build --no-bundle`, place the files Tauri would otherwise bundle next to
// the release executable: the Stockfish engine with its licence and source archive, and
// the third-party licences. Without them the executable cannot find its engine once it
// is moved off the build machine. Mirrors "bundle.resources" in src-tauri/tauri.conf.json.
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(root, "src-tauri", "target");
const release = join(target, "release");

if (!existsSync(join(release, "chessfuly.exe")) && !existsSync(join(release, "chessfuly"))) {
  console.error(`No release build found in ${release}. Run "npx tauri build --no-bundle" first.`);
  process.exit(1);
}

const copies = [
  [join(root, "src-tauri", "resources", "engines", "stockfish"), join(release, "engines", "stockfish")],
  [join(root, "licenses"), join(release, "licenses")],
];
for (const [from, to] of copies) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) cpSync(join(from, name), join(to, name), { recursive: true });
  console.log(`Copied ${from} -> ${to}`);
}
