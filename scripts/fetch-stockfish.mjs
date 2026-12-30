// Downloads the official Stockfish 19 Windows build that Chessfuly bundles, checks it against a
// pinned SHA-256 and places it at src-tauri/resources/engines/stockfish/stockfish.exe.
// The binary is ~98 MB, so it is not stored in git; its licence, AUTHORS file and source archive are.
//   node scripts/fetch-stockfish.mjs [output-dir]
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, copyFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const URL_ZIP = "https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-windows-x86-64-universal.zip";
const SHA256 = "45bc8e4969147db9c2eb533810637994619bff0eacc81ccfd9854394901bcbd0";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(process.argv[2] ?? join(root, "src-tauri", "resources", "engines", "stockfish"));
const out = join(outDir, "stockfish.exe");
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

if (existsSync(out) && sha(out) === SHA256) {
  console.log(`Stockfish already present and verified: ${out}`);
  process.exit(0);
}

const work = mkdtempSync(join(tmpdir(), "chessfuly-sf-"));
try {
  console.log(`Downloading ${URL_ZIP}`);
  const res = await fetch(URL_ZIP);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  const zip = join(work, "stockfish.zip");
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  // bsdtar (built into Windows 10+, macOS and most Linux distributions) reads zip files.
  execFileSync("tar", ["-xf", zip, "-C", work]);
  const exes = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.exe$/i.test(n)) exes.push(p); } };
  walk(work);
  const match = exes.find((p) => sha(p) === SHA256);
  if (!match) throw new Error(`No executable in the archive matches the pinned SHA-256 (found: ${exes.map((p) => p.split(/[\\/]/).pop()).join(", ") || "none"})`);
  mkdirSync(outDir, { recursive: true });
  copyFileSync(match, out);
  console.log(`Verified SHA-256 ${SHA256}\nSaved ${out}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
