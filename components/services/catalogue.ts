// Edstellar Services default catalogue (BRD v2.1 §7.4) — configurable data constant. Each offering
// has a description and an "Add to request" action. Names are the stable keys used by the
// recommendation rules and "Prefill from my needs".
export interface Offering { nm: string; desc: string }
export interface CatalogueGroup { cat: "Consulting" | "Corporate Training" | "Platforms" | "Solutions"; items: Offering[] }

export const OFFER = {
  tna: "TNA/TNI",
  od: "Organisational Development (OD)",
  lsd: "Learning Strategy & Design",
  talent: "Talent Assessments",
  cfd: "Competency Framework Design",
  ilt: "Instructor-led & virtual training",
  blended: "Blended / on-the-job learning",
  leadership: "Leadership development",
  compliance: "Compliance & safety training",
  sip: "Skills Intelligence Platform",
  engine: "TNA/TNI Engine",
  tooling: "Assessment & LMS tooling",
  ct: "Capability Transformation",
  imperium: "Imperium",
  polaris: "Polaris",
  invensis: "Invensis Learning",
} as const;

export const CATALOGUE: CatalogueGroup[] = [
  { cat: "Consulting", items: [
    { nm: OFFER.tna, desc: "Structured diagnosis of capability gaps and prioritised programme demand — the method behind this engine, run as a consulting engagement." },
    { nm: OFFER.od, desc: "Structure, process, culture and role-clarity interventions where the cause of a gap is not skill." },
    { nm: OFFER.lsd, desc: "Learning architecture, curricula and blended programme design aligned to the strategic priorities." },
    { nm: OFFER.talent, desc: "Behavioural and technical assessments that add objective evidence alongside self and manager ratings." },
    { nm: OFFER.cfd, desc: "Build or refresh the role → skill → level framework in your own taxonomy." },
  ]},
  { cat: "Corporate Training", items: [
    { nm: OFFER.ilt, desc: "Facilitated programmes across technical, digital, behavioural and functional domains — in the room or virtual." },
    { nm: OFFER.blended, desc: "Coaching, mentoring and workplace application paired with formal training." },
    { nm: OFFER.leadership, desc: "First-time supervisor to senior-leader pathways." },
    { nm: OFFER.compliance, desc: "Regulated and certifiable programmes — process safety, quality, HSE and regulatory compliance." },
  ]},
  { cat: "Platforms", items: [
    { nm: OFFER.sip, desc: "Enterprise skills data, dashboards and workforce capability analytics beyond a single cycle." },
    { nm: OFFER.engine, desc: "This TNA/TNI Engine for the next cycle or further business units." },
    { nm: OFFER.tooling, desc: "Deliver assessments and push the locked training calendar to your LMS." },
  ]},
  { cat: "Solutions", items: [
    { nm: OFFER.ct, desc: "End-to-end diagnose → design → deliver → measure, run as a managed capability programme." },
    { nm: OFFER.imperium, desc: "Imperium — Edstellar's executive and leadership capability solution." },
    { nm: OFFER.polaris, desc: "Polaris — Edstellar's guided capability-building solution for priority workforce segments." },
    { nm: OFFER.invensis, desc: "Invensis Learning — accredited professional certifications (project, service, quality management and more)." },
  ]},
];

export const TIMELINES = ["This quarter", "Next 6 months", "This financial year", "Exploring, no date yet"] as const;

/** Indicative budget ranges in the reporting currency, plus "To be discussed". */
export function budgetRanges(currency: string, symbol: string, locale: string): string[] {
  const f = (n: number) => symbol + n.toLocaleString(locale);
  const cuts = currency === "INR" ? [500000, 2500000, 10000000] : currency === "AED" ? [50000, 200000, 750000] : [10000, 50000, 200000];
  return [`Under ${f(cuts[0])}`, `${f(cuts[0])} – ${f(cuts[1])}`, `${f(cuts[1])} – ${f(cuts[2])}`, `Above ${f(cuts[2])}`, "To be discussed"];
}
