// Translation helper for agents/translators.
//   node scripts/i18n-chunks.mjs split <lang> [size]   -> lib/i18n/work/<lang>/chunk-NN.en.json (untranslated strings only)
//   node scripts/i18n-chunks.mjs merge <lang>          -> merges lib/i18n/work/<lang>/chunk-NN.<lang>.json into lib/i18n/messages/<lang>.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [cmd, lang, sizeArg] = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(path.join(ROOT, "lib/i18n/strings.en.json"), "utf8"));
const msgPath = path.join(ROOT, "lib/i18n/messages", `${lang}.json`);
const msgs = JSON.parse(fs.readFileSync(msgPath, "utf8"));
const work = path.join(ROOT, "lib/i18n/work", lang);
const ph = (s) => JSON.stringify((s.match(/\{\w+\}/g) || []).sort());
if (cmd === "split") {
  const size = Number(sizeArg || 350);
  const todo = all.filter((k) => !msgs[k]);
  fs.mkdirSync(work, { recursive: true });
  for (let i = 0; i * size < todo.length; i++) {
    const f = path.join(work, `chunk-${String(i + 1).padStart(2, "0")}.en.json`);
    fs.writeFileSync(f, JSON.stringify(todo.slice(i * size, (i + 1) * size), null, 1) + "\n");
  }
  console.log(`${todo.length} untranslated -> ${Math.ceil(todo.length / size)} chunks in ${path.relative(ROOT, work)}`);
} else if (cmd === "merge") {
  let added = 0, bad = [];
  for (const f of fs.readdirSync(work).filter((x) => x.endsWith(`.${lang}.json`)).sort()) {
    const part = JSON.parse(fs.readFileSync(path.join(work, f), "utf8"));
    for (const [k, v] of Object.entries(part)) {
      if (!all.includes(k) || typeof v !== "string" || !v.trim()) continue;
      if (ph(k) !== ph(v)) { bad.push(k); continue; }
      if (!msgs[k]) added++;
      msgs[k] = v;
    }
  }
  const sorted = Object.fromEntries(Object.keys(msgs).sort((a, b) => a.localeCompare(b)).map((k) => [k, msgs[k]]));
  fs.writeFileSync(msgPath, JSON.stringify(sorted, null, 1) + "\n");
  console.log(`merged ${added} new · ${Object.keys(sorted).length}/${all.length} total · ${bad.length} rejected (placeholder mismatch)`);
  bad.slice(0, 20).forEach((k) => console.log("  ✗", k));
}
