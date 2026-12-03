// Edstellar course-catalogue matching for roadmap programmes.
// The catalogue is a snapshot of edstellar.com's public course list (lib/catalogue/edstellar-courses.json,
// rebuilt by `node scripts/build-edstellar-catalogue.mjs`). Matching is rules-based and deterministic —
// no AI step, so it runs in every AI mode: the programme's name (and domain, weighted lower) is
// tokenised, and each course is scored by the IDF-weighted overlap with its title (and category,
// weighted lower), normalised by how much of the programme's name the course covers. A course is only
// suggested when it covers enough of the programme name; otherwise the programme shows no match rather
// than a misleading one.
import catalogue from "./edstellar-courses.json";

export interface CatalogueCourse { id: string; title: string; category: string; url: string }
export interface CourseMatch extends CatalogueCourse { score: number }

export const CATALOGUE_SOURCE: string = catalogue.source;
export const CATALOGUE_FETCHED_AT: string = catalogue.fetchedAt;
export const CATALOGUE_SIZE: number = catalogue.courses.length;

const STOP = new Set([
  "a", "an", "and", "the", "of", "for", "to", "in", "on", "with", "at", "by", "from", "into", "&", "vs",
  "course", "courses", "training", "program", "programme", "programs", "programmes", "skill", "skills",
  "introduction", "intro", "fundamentals", "basics", "essentials", "foundation", "foundations", "advanced",
  "intermediate", "beginner", "beginners", "overview", "mastering", "mastery", "masterclass", "practical",
  "effective", "applied", "workshop", "corporate", "level", "using", "how", "your", "its", "it",
  // generic method words that say how, not what — they would otherwise sink a match ("Negotiation Techniques")
  "technique", "techniques", "practice", "practices", "conversations", "ways", "working",
]);
// Short forms and spelling variants that would otherwise never meet.
const ALIAS: Record<string, string> = {
  ai: "artificialintelligence", ml: "machinelearning", hse: "safety", ehs: "safety", hr: "human-resources",
  "behaviour": "behavior", "behavioural": "behavior", "behavioral": "behavior", organisational: "organization", organizational: "organization",
  organisation: "organization", analyse: "analysis", analyze: "analysis", analysing: "analysis", analyzing: "analysis", analytical: "analysis", analytics: "analysis",
  optimisation: "optimization", programming: "programming", coding: "programming", modelling: "modeling",
  communicating: "communication", communications: "communication", negotiating: "negotiation", presenting: "presentation", presentations: "presentation",
  leading: "leadership", leader: "leadership", leaders: "leadership",
  cyber: "cybersecurity",
};

function stem(word: string): string {
  let w = word;
  if (ALIAS[w]) return ALIAS[w];
  w = w.replace(/isation(s?)$/, "ization$1").replace(/ising$/, "izing").replace(/ised$/, "ized"); // UK → US spelling
  if (ALIAS[w]) return ALIAS[w];
  if (w.length > 5 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) return w.slice(0, -1);
  return w;
}

export function tokens(s: string): string[] {
  // "IT" (information technology) must survive the lower-casing that turns it into the filler word "it".
  const words = s.replace(/\bIT\b/g, "infotech").toLowerCase().replace(/artificial\s+intelligence/g, "ai").replace(/machine\s+learning/g, "ml").replace(/power\s+bi/g, "powerbi").replace(/cyber\s+security/g, "cybersecurity").replace(/[^a-z0-9+#]+/g, " ").split(" ").filter(Boolean);
  return [...new Set(words.filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w))).map(stem))];
}

interface Indexed { c: CatalogueCourse; title: Set<string>; cat: Set<string> }
let index: { docs: Indexed[]; idf: Map<string, number> } | null = null;
let MIN_IDF = 0;

function getIndex() {
  if (index) return index;
  const docs: Indexed[] = (catalogue.courses as CatalogueCourse[]).map((c) => ({ c, title: new Set(tokens(c.title)), cat: new Set(tokens(c.category)) }));
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set([...d.title, ...d.cat])) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length;
  const idf = new Map([...df].map(([t, n]) => [t, Math.log(1 + N / n)]));
  { const v = [...idf.values()].sort((a, b) => a - b); MIN_IDF = v[Math.floor(v.length / 2)]; }
  index = { docs, idf };
  return index;
}

/** Minimum share of the programme name's (IDF-weighted) terms a course must cover to be suggested. */
export const MIN_COVERAGE = 0.6;
/** Score at or above which a suggestion is labelled a close match (else "related"). */
export const CLOSE_MATCH = 0.85;

/**
 * Top Edstellar courses for a programme. `name` is the programme (skill / competency) name; `domain`
 * is its framework domain, used only to break ties between courses that cover the name equally.
 */
export function matchCourses(name: string, domain?: string | null, limit = 3): CourseMatch[] {
  const { docs, idf } = getIndex();
  const q = tokens(name);
  const dq = domain ? tokens(domain).filter((t) => !q.includes(t)) : [];
  // A word no course uses can't be matched by any course. Weighting it as the rarest word let one odd
  // word sink a good match; weighting it as the commonest let generic words alone match. The median
  // weight is the tested middle (see the matching-rules doc).
  const w = (t: string) => idf.get(t) ?? MIN_IDF;
  const total = q.reduce((a, t) => a + w(t), 0);
  if (!total) return [];
  const scored: CourseMatch[] = [];
  for (const d of docs) {
    let hit = 0;
    for (const t of q) hit += d.title.has(t) ? w(t) : d.cat.has(t) ? 0.2 * w(t) : 0;
    const coverage = hit / total;
    if (coverage < MIN_COVERAGE) continue;
    // Prefer courses whose title is mostly about this programme (fewer unrelated title terms).
    const extra = [...d.title].filter((t) => !q.includes(t)).length;
    const ctx = dq.reduce((a, t) => a + (d.title.has(t) || d.cat.has(t) ? 0.05 : 0), 0);
    const score = Math.round((coverage + ctx - 0.03 * extra) * 1000) / 1000;
    if (score >= MIN_COVERAGE) scored.push({ ...d.c, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.title.length - b.title.length).slice(0, limit);
}

/** Link to the full catalogue, for programmes with no confident match. */
export const CATALOGUE_URL = "https://www.edstellar.com/corporate-training-catalog";
