// Collects every translatable UI string (literal arguments of t("…") and tx("…")) from the app
// source and writes lib/i18n/strings.en.json (sorted list). With --check, reports per language
// how many strings are still untranslated and which translated keys no longer exist.
//   node scripts/i18n-extract.mjs            write the list
//   node scripts/i18n-extract.mjs --check    coverage report
import fs from "node:fs";
import path from "node:path";

import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIRS = ["app", "components", "lib"];
const SKIP = /node_modules|\.next|lib\/i18n\/messages/;
const files = [];
DIRS.forEach((d) => (function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (SKIP.test(p)) continue;
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?)$/.test(e.name)) files.push(p);
  }
})(path.join(ROOT, d)));

// t("..."), t('...'), t(`...`) without ${}; also tx(...). Handles escaped quotes.
const RE = /\b(?:t|tx)\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\$]|\\.)*)`)\s*[,)]/g;
const keys = new Map();
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(RE)) {
    const raw = m[1] ?? m[2] ?? m[3];
    let s;
    try { s = m[3] !== undefined ? raw.replace(/\\`/g, "`").replace(/\\\\/g, "\\") : JSON.parse('"' + raw.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"') + '"'); }
    catch { s = raw; }
    if (!s.trim()) continue;
    if (!keys.has(s)) keys.set(s, path.relative(ROOT, f));
  }
}
const list = [...keys.keys()].sort((a, b) => a.localeCompare(b));
const out = path.join(ROOT, "lib/i18n/strings.en.json");

if (process.argv.includes("--check")) {
  const msgDir = path.join(ROOT, "lib/i18n/messages");
  for (const f of fs.readdirSync(msgDir).filter((x) => x.endsWith(".json")).sort()) {
    const m = JSON.parse(fs.readFileSync(path.join(msgDir, f), "utf8"));
    const missing = list.filter((k) => !m[k]);
    const stale = Object.keys(m).filter((k) => !keys.has(k));
    const badVars = list.filter((k) => m[k] && JSON.stringify((k.match(/\{\w+\}/g) || []).sort()) !== JSON.stringify((m[k].match(/\{\w+\}/g) || []).sort()));
    console.log(`${f.padEnd(9)} ${String(list.length - missing.length).padStart(5)}/${list.length} translated · ${missing.length} missing · ${stale.length} stale · ${badVars.length} placeholder mismatches`);
  }
} else {
  fs.writeFileSync(out, JSON.stringify(list, null, 1) + "\n");
  console.log(`${list.length} strings from ${files.length} files -> ${path.relative(ROOT, out)}`);
}
