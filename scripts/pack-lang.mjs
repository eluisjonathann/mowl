// Packs lang/*.json into lang.zip for the release (the file the in-app updater and
// Scoop fetch) and signs it like Mowl.exe, so the release gets lang.zip + lang.zip.sig.
//
//   pnpm pack-lang [outdir]        default outdir: release/
//
// The zip holds a top-level lang/ folder with every <code>.json (also en.json, the
// translators' template) — never a *.user.json. Uses the `tar` that ships with
// Windows 10+ (bsdtar writes zip with forward slashes).
//
// A translation fix needs no new version: run this, then
//   gh release upload v<current> release/lang.zip release/lang.zip.sig --clobber
// Installed copies notice the re-uploaded asset on their next update check.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, copyFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const outDir = resolve(process.argv[2] ?? join(root, "release"));
mkdirSync(outDir, { recursive: true });
const zip = join(outDir, "lang.zip");

const stage = mkdtempSync(join(tmpdir(), "mowl-lang-"));
try {
  mkdirSync(join(stage, "lang"));
  const files = readdirSync(join(root, "lang")).filter((f) => /^[a-z][a-z0-9-]+\.json$/.test(f));
  for (const f of files) copyFileSync(join(root, "lang", f), join(stage, "lang", f));
  rmSync(zip, { force: true });
  // the Windows tar (bsdtar), not the GNU tar that Git Bash puts first on PATH
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\Windows", "System32", "tar.exe") : "tar";
  const r = spawnSync(tar, ["-a", "-c", "-f", zip, "-C", stage, "lang"], { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log(`packed ${files.length} languages -> ${zip}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}

const s = spawnSync(process.execPath, [join(root, "scripts", "sign-release.mjs"), zip], { stdio: "inherit" });
process.exit(s.status ?? 1);
