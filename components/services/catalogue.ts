// Edstellar Services default catalogue (BRD v2.1 §7.4) — configurable data constant. Each offering
// has a description and an "Add to request" action. Names are the stable keys used by the
// recommendation rules and "Prefill from my needs".
import { tx } from "@/lib/i18n/config";

export interface Offering { nm: string; desc: string }
export interface CatalogueGroup { cat: "Consulting" | "Corporate Training" | "Platforms" | "Solutions"; items: Offering[] }

export const OFFER = {
  tna: "TNA/TNI",
  od: tx("Organisational Development (OD)"),
  lsd: tx("Learning Strategy & Design"),
  talent: tx("Talent Assessments"),
  cfd: tx("Competency Framework Design"),
  ilt: tx("Instructor-led & virtual training"),
  blended: tx("Blended / on-the-job learning"),
  leadership: tx("Leadership development"),
  compliance: tx("Compliance & safety training"),
  sip: tx("Skills Intelligence Platform"),
  engine: "TNA/TNI Engine",
  tooling: tx("Assessment & LMS tooling"),
  ct: tx("Capability Transformation"),
  imperium: "Imperium",
  polaris: "Polaris",
  invensis: "Invensis Learning",
} as const;

export const CATALOGUE: CatalogueGroup[] = [
  { cat: tx("Consulting"), items: [
    { nm: OFFER.tna, desc: tx("Structured diagnosis of capability gaps and prioritised programme demand — the method behind this engine, run as a consulting engagement.") },
    { nm: OFFER.od, desc: tx("Structure, process, culture and role-clarity interventions where the cause of a gap is not skill.") },
    { nm: OFFER.lsd, desc: tx("Learning architecture, curricula and blended programme design aligned to the strategic priorities.") },
    { nm: OFFER.talent, desc: tx("Behavioural and technical assessments that add objective evidence alongside self and manager ratings.") },
    { nm: OFFER.cfd, desc: tx("Build or refresh the role → skill → level framework in your own taxonomy.") },
  ]},
  { cat: tx("Corporate Training"), items: [
    { nm: OFFER.ilt, desc: tx("Facilitated programmes across technical, digital, behavioural and functional domains — in the room or virtual.") },
    { nm: OFFER.blended, desc: tx("Coaching, mentoring and workplace application paired with formal training.") },
    { nm: OFFER.leadership, desc: tx("First-time supervisor to senior-leader pathways.") },
    { nm: OFFER.compliance, desc: tx("Regulated and certifiable programmes — process safety, quality, HSE and regulatory compliance.") },
  ]},
  { cat: tx("Platforms"), items: [
    { nm: OFFER.sip, desc: tx("Enterprise skills data, dashboards and workforce capability analytics beyond a single cycle.") },
    { nm: OFFER.engine, desc: tx("This TNA/TNI Engine for the next cycle or further business units.") },
    { nm: OFFER.tooling, desc: tx("Deliver assessments and push the locked training calendar to your LMS.") },
  ]},
  { cat: tx("Solutions"), items: [
    { nm: OFFER.ct, desc: tx("End-to-end diagnose → design → deliver → measure, run as a managed capability programme.") },
    { nm: OFFER.imperium, desc: tx("Imperium — Edstellar's executive and leadership capability solution.") },
    { nm: OFFER.polaris, desc: tx("Polaris — Edstellar's guided capability-building solution for priority workforce segments.") },
    { nm: OFFER.invensis, desc: tx("Invensis Learning — accredited professional certifications (project, service, quality management and more).") },
  ]},
];

export const TIMELINES = [tx("This quarter"), tx("Next 6 months"), tx("This financial year"), tx("Exploring, no date yet")] as const;

/** Indicative budget ranges in the reporting currency, plus "To be discussed". */
export function budgetRanges(currency: string, symbol: string, locale: string): string[] {
  const f = (n: number) => symbol + n.toLocaleString(locale);
  const cuts = currency === "INR" ? [500000, 2500000, 10000000] : currency === "AED" ? [50000, 200000, 750000] : [10000, 50000, 200000];
  return [`Under ${f(cuts[0])}`, `${f(cuts[0])} – ${f(cuts[1])}`, `${f(cuts[1])} – ${f(cuts[2])}`, `Above ${f(cuts[2])}`, tx("To be discussed")];
}
