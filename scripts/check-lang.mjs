// Checks the language files in lang/ against lang/en.json (the reference).
//
//   pnpm check-lang            report every file
//   pnpm check-lang de es      only these
//
// Errors (exit code 1): broken JSON, a non-string value, a placeholder like
// {name} that differs from English, a key English does not have.
// Warnings: keys that are still missing (they fall back to English in the app).

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = new URL("../lang/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (f) => JSON.parse(readFileSync(join(dir, f), "utf8").replace(/^﻿/, ""));
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

const en = read("en.json");
const only = new Set(process.argv.slice(2));
const files = readdirSync(dir)
  .filter((f) => /^[a-z][a-z0-9-]+\.json$/.test(f) && f !== "en.json")
  .filter((f) => only.size === 0 || only.has(f.replace(/\.json$/, "")));

let errors = 0;
for (const f of files) {
  let lang;
  try {
    lang = read(f);
  } catch (e) {
    console.log(`${f}: ERROR not valid JSON (${e.message})`);
    errors++;
    continue;
  }
  const problems = [];
  const missing = [];
  if (typeof lang._name !== "string" || !lang._name.trim()) problems.push(`"_name" (the language's own name) is missing`);
  for (const [k, v] of Object.entries(lang)) {
    if (k === "_name") continue;
    if (!(k in en)) problems.push(`unknown key "${k}"`);
    else if (typeof v !== "string") problems.push(`"${k}" is not a string`);
    else if (placeholders(v) !== placeholders(en[k])) problems.push(`"${k}": placeholders differ from English ({${placeholders(en[k])}})`);
  }
  for (const k of Object.keys(en)) if (k !== "_name" && !(k in lang)) missing.push(k);
  const done = Object.keys(en).length - 1 - missing.length;
  console.log(`${f.padEnd(10)} ${done}/${Object.keys(en).length - 1} texts${problems.length ? "" : "  ok"}`);
  for (const p of problems) console.log(`   ERROR ${p}`);
  if (missing.length) console.log(`   missing (English is used): ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? `, … ${missing.length} in total` : ""}`);
  errors += problems.length;
}
process.exit(errors ? 1 : 0);
