#!/usr/bin/env node
// Rebuilds lib/catalogue/edstellar-courses.json from Edstellar's public site.
//   node scripts/build-edstellar-catalogue.mjs
// Source of truth = https://www.edstellar.com/sitemap.xml (every /corporate-training/<category>/<slug>
// URL is one course). Course titles come from the category listing pages ("Click here to view the X
// training program"); any course not named on a listing page falls back to a title derived from its slug.
// Category names come from each category page's <h1>/<title>. Fetches are sequential with a short pause.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "https://www.edstellar.com";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "catalogue", "edstellar-courses.json");
const UA = "Mozilla/5.0 (compatible; TNA-TNI-Engine catalogue sync)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const decode = (s) =>
  s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();

async function get(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { "user-agent": UA } });
    if (res.ok) return res.text();
    await sleep(1000 * (attempt + 1));
  }
  throw new Error(`GET ${url} failed`);
}

const slugTitle = (slug) =>
  slug.replace(/-course$/, "").split("-").map((w) => (w.length <= 3 && /^(ai|ml|it|hr|sap|aws|iso|gdpr|esg|hse|ux|ui|api|sql|bi|crm|erp)$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");

const sitemap = await get(`${BASE}/sitemap.xml`);
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
const courseUrls = locs.filter((u) => /\/corporate-training\/[^/]+\/[^/]+$/.test(u));
const categorySlugs = [...new Set(courseUrls.map((u) => u.split("/")[4]))].sort();
console.log(`${courseUrls.length} courses in ${categorySlugs.length} categories`);

const titles = new Map(); // path -> title
const categoryNames = new Map();
for (const cat of categorySlugs) {
  let html = "";
  try { html = await get(`${BASE}/corporate-training/${cat}`); } catch (e) { console.warn(String(e)); continue; }
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const t = html.match(/<title>([^<|]+)/);
  const raw = decode((h1 ? h1[1].replace(/<[^>]+>/g, " ") : t ? t[1] : "").replace(/\s+/g, " "));
  const name = raw.replace(/\s*(Corporate )?Training( Courses| Programs)?\s*$/i, "").trim();
  categoryNames.set(cat, (/^Corporate (Communications|Governance)$/.test(name) ? name : name.replace(/^Corporate\s+/, "")) || slugTitle(cat));
  for (const m of html.matchAll(/href="(\/corporate-training\/[^/"]+\/[^/"]+)"[^>]*title="Click here to view the ([^"]+?) training program"/g)) {
    if (!titles.has(m[1])) titles.set(m[1], decode(m[2]));
  }
  process.stdout.write(".");
  await sleep(300);
}
console.log();

const courses = courseUrls.map((u) => {
  const path = u.replace(BASE, "");
  const [, , category, slug] = path.split("/");
  return { id: slug, title: titles.get(path) ?? slugTitle(slug), category: categoryNames.get(category) ?? slugTitle(category), url: u };
}).sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));

const named = courses.filter((c) => titles.has(c.url.replace(BASE, ""))).length;
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ source: `${BASE}/corporate-training-catalog`, fetchedAt: new Date().toISOString().slice(0, 10), courses }, null, 0) + "\n");
console.log(`wrote ${courses.length} courses (${named} titled from listings, ${courses.length - named} from slugs) → ${OUT}`);
