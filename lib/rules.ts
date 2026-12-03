// BRD v2.1 shared rules — pure, client-safe. Every surface that bands a gap, classifies a perception
// delta, resolves "current level", picks a default intervention or start quarter must use these so
// the figures are identical everywhere (v2.1 decisions 1, 4, 9, 12). Configurable values live in
// OrgSettings (lib/settings.ts) and are passed in; the defaults below are the BRD defaults.
import { LEVEL_NAME, type Criticality } from "@/lib/constants";
import { tx } from "@/lib/i18n/config";

// --------------------------------------------------------------------------- org settings
export type GapAnchor = "manager" | "average" | "lower";

export interface OrgSettings {
  /** §6.8 current-level anchor: Manager (default) / Average of self and manager / Lower of the two. */
  gapAnchor: GapAnchor;
  /** §11.4 employee sees the raw manager rating behind their delta — off by default. */
  managerRatingVisible: boolean;
  /** §6.10 employee's own IDP view: read-only or may propose a status. */
  employeeIdpStatus: "readonly" | "propose";
  /** §6.4b exception rules. */
  calibration: { shortfall: number; disagree: number; combinedDelta: number };
  /** §6.9 employee-request volume threshold for a candidate programme. */
  reqThreshold: number;
  /** §6.10 active IDP priorities per person; path covers the top N gaps. */
  idpActiveCap: number;
  pathTopGaps: number;
  /** §6.10 available training days per employee per cycle. */
  capacityDays: number;
  /** §6.10 default step durations (days) by intervention. */
  stepDays: { formal: number; coachOjt: number; ojtMentor: number; coaching: number; selfPaced: number };
  /** §6.9 individual priority → start quarter cut-points (Q1 ≥ a, Q2 ≥ b, Q3 ≥ c, else Q4). */
  quarterCuts: [number, number, number];
  /** §6.11 roadmap placement. */
  roadmap: { quarterCapacity: number; maxPerQuarter: number };
  /** §6.11 per-head rates in thousands of the reporting currency + pot bounds. */
  budget: { formal: number; coaching: number; ojt: number; assessment: number; vendor: number; potMin: number; potMax: number; pot: number };
  /** §6.11 calendar scheduling. */
  calendar: { loadThreshold: number; cohortStaggerDays: number; weeksLarge: number; weeksMedium: number; weeksSmall: number; largeFrom: number; mediumFrom: number };
  /** §7.5 analytics thresholds. */
  analytics: { gapClosed: number; improved: number; mover: number };
  /** §6.6 focus-group invite. */
  fgd: { durationMinutes: number; inviteTemplate: string; targetSize: number };
  /**
   * Cycle design, answered by an organisation owner in Organisation Setup. `null` = not answered yet.
   * focusGroups: run focus groups in this cycle (unanswered → included, the pre-existing behaviour).
   * otherAssessments: add the Other Assessments tab (MBTI, DiSC, Edstellar assessment services, custom).
   */
  cycleDesign: { focusGroups: boolean | null; otherAssessments: boolean | null };
  /** Other assessments planned for this cycle (tracked as supporting evidence; never enter the gap ranking). */
  otherAssessments: OtherAssessment[];
  /** §6.1 tenant synonym extensions: target field → extra header synonyms. */
  synonyms: Record<string, string[]>;
}

export const DEFAULT_FGD_INVITE =
  "Hi [name],\n\nYou're invited to a focus group for the [cycle] training-needs cycle.\n\nWhen: [date] at [time] ([duration] minutes)\nWhere: [location] (in person)\nFacilitator: [facilitator]\n\nThe session is cohort-level and nothing you say is attributed to you by name. Please confirm your attendance by replying to this email.\n\nThank you.";

// --------------------------------------------------------------------------- cycle design
export type OtherAssessmentKind = "MBTI" | "DISC" | "EDSTELLAR" | "CUSTOM";
export const OTHER_ASSESSMENT_STATUSES = [tx("Planned"), tx("Requested"), tx("In progress"), tx("Completed")] as const;
export type OtherAssessmentStatus = (typeof OTHER_ASSESSMENT_STATUSES)[number];
export interface OtherAssessment {
  id: string;
  kind: OtherAssessmentKind;
  name: string;
  provider: string;
  purpose: string;
  audience: string;
  status: OtherAssessmentStatus;
  notes: string;
  /** Edstellar Services request raised for this assessment (ServiceRequest id). */
  serviceRequestId: string | null;
  addedBy: string;
  addedAt: string;
}

/** Which optional stages are in this cycle's flow. Focus groups stay in unless an owner said no. */
export function cycleFlow(s: Pick<OrgSettings, "cycleDesign">): { focusGroups: boolean; otherAssessments: boolean } {
  return { focusGroups: s.cycleDesign.focusGroups !== false, otherAssessments: s.cycleDesign.otherAssessments === true };
}

export const DEFAULT_SETTINGS: OrgSettings = {
  gapAnchor: "manager",
  managerRatingVisible: false,
  employeeIdpStatus: "readonly",
  calibration: { shortfall: 1.5, disagree: 1.0, combinedDelta: 0.5 },
  reqThreshold: 20,
  idpActiveCap: 6,
  pathTopGaps: 5,
  capacityDays: 12,
  stepDays: { formal: 4, coachOjt: 3, ojtMentor: 2, coaching: 2, selfPaced: 2 },
  quarterCuts: [6, 4, 2.5],
  roadmap: { quarterCapacity: 260, maxPerQuarter: 2 },
  budget: { formal: 6, coaching: 9, ojt: 2, assessment: 0.5, vendor: 0.3, potMin: 1000, potMax: 20000, pot: 8000 },
  calendar: { loadThreshold: 300, cohortStaggerDays: 10, weeksLarge: 6, weeksMedium: 4, weeksSmall: 3, largeFrom: 200, mediumFrom: 120 },
  analytics: { gapClosed: 0.8, improved: 0.3, mover: 0.2 },
  fgd: { durationMinutes: 60, inviteTemplate: DEFAULT_FGD_INVITE, targetSize: 8 },
  cycleDesign: { focusGroups: null, otherAssessments: null },
  otherAssessments: [],
  synonyms: {},
};

/** Parse stored settings JSON over the defaults (deep-merges one level for grouped settings). */
export function parseSettings(json: string | null | undefined): OrgSettings {
  let raw: Record<string, unknown> = {};
  try { raw = json ? JSON.parse(json) : {}; } catch { raw = {}; }
  const out = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
  for (const [k, v] of Object.entries(raw)) {
    const d = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[k];
    if (d === undefined) continue;
    out[k] = d && typeof d === "object" && !Array.isArray(d) && v && typeof v === "object" && !Array.isArray(v) ? { ...(d as object), ...(v as object) } : v;
  }
  return out as unknown as OrgSettings;
}

// --------------------------------------------------------------------------- current level / anchor
export const ANCHOR_LABEL: Record<GapAnchor, string> = { manager: tx("manager rating"), average: tx("average of self and manager"), lower: tx("lower of self and manager") };
export const ANCHOR_OPTIONS: { value: GapAnchor; label: string }[] = [
  { value: "manager", label: tx("Manager (default)") },
  { value: "average", label: tx("Average of self and manager") },
  { value: "lower", label: tx("Lower of the two") },
];
/** The label every gap view carries: "gap = required − <anchor>". */
export const anchorFormula = (a: GapAnchor) => `gap = required − ${ANCHOR_LABEL[a]}`;

/**
 * Current level under the active anchor. `manager` is the EFFECTIVE manager value (a Department Head
 * calibration replaces the original before the anchor applies). Without a manager rating the self
 * rating is used under every anchor (low-confidence fallback).
 */
export function resolveCurrent(self: number | null, manager: number | null, anchor: GapAnchor): number | null {
  if (manager == null) return self;
  if (self == null || anchor === "manager") return manager;
  if (anchor === "average") return (self + manager) / 2;
  return Math.min(self, manager);
}

// --------------------------------------------------------------------------- heat bands (§6.8)
export type GapBandKey = "critical" | "high" | "moderate" | "lowmod" | "ok";
export interface GapBand { key: GapBandKey; label: string; color: string; bg: string }
export const GAP_BANDS: (GapBand & { min: number })[] = [
  { key: "critical", label: tx("Critical"), min: 2.4, color: "var(--g-crit)", bg: "var(--g-crit-bg)" },
  { key: "high", label: tx("High"), min: 1.8, color: "var(--g-hi)", bg: "var(--g-hi-bg)" },
  { key: "moderate", label: tx("Moderate"), min: 1.2, color: "var(--g-mod)", bg: "var(--g-mod-bg)" },
  { key: "lowmod", label: tx("Low-moderate"), min: 0.7, color: "var(--g-lm)", bg: "var(--g-lm-bg)" },
  { key: "ok", label: tx("OK"), min: -Infinity, color: "var(--g-ok)", bg: "var(--g-ok-bg)" },
];
/** Identical gap banding on every surface: ≥2.4 Critical · 1.8–2.39 High · 1.2–1.79 Moderate · 0.7–1.19 Low-moderate · <0.7 OK. */
export function gapBand(gap: number | null | undefined): GapBand {
  const g = gap ?? 0;
  return GAP_BANDS.find((b) => g >= b.min) ?? GAP_BANDS[GAP_BANDS.length - 1];
}
/** Four-step scale for required-level cells (L1–L4). */
export const REQUIRED_SHADES = ["", "#e8eef5", "#c9d8ea", "#93b2d3", "#5b86b4"];

// --------------------------------------------------------------------------- perception (§6.8, decision 4)
export const PERCEPTION_THRESHOLD = 0.3;
export type PerceptionClass = "Aligned" | "Over-confident" | "Under-confident";
export function perceptionClass(delta: number | null | undefined): PerceptionClass | null {
  if (delta == null) return null;
  if (delta >= PERCEPTION_THRESHOLD) return tx("Over-confident");
  if (delta <= -PERCEPTION_THRESHOLD) return tx("Under-confident");
  return tx("Aligned");
}
export const PERCEPTION_HINT: Record<PerceptionClass, string> = {
  Aligned: tx("Self and manager agree"),
  "Over-confident": tx("The real gap may be larger"),
  "Under-confident": tx("May need confidence or exposure"),
};

// --------------------------------------------------------------------------- coverage (§6.8)
export function coverageBand(pct: number): { key: "good" | "moderate" | "low"; label: string; lowConfidence: boolean } {
  if (pct >= 75) return { key: "good", label: tx("Good"), lowConfidence: false };
  if (pct >= 60) return { key: "moderate", label: tx("Moderate"), lowConfidence: false };
  return { key: "low", label: tx("Low confidence"), lowConfidence: true };
}
export const MATERIAL_GAP_V21 = 0.8;

// --------------------------------------------------------------------------- criticality / required defaults
/** skill's own criticality → its domain default → C2. `defaulted` marks the fallback (flagged in UI). */
export function critOf(own: string | null | undefined, domainDefault?: string | null): { crit: Criticality; defaulted: boolean } {
  if (own) return { crit: own as Criticality, defaulted: false };
  if (domainDefault) return { crit: domainDefault as Criticality, defaulted: false };
  return { crit: "C2", defaulted: true };
}
/** Initial criticality derived from required level (4 = C1, 3 = C2, 2 = C3, 1 = C4). */
export function critFromRequired(level: number | null | undefined): Criticality | null {
  if (!level) return null;
  return (["C4", "C4", "C3", "C2", "C1"][Math.max(1, Math.min(4, Math.round(level)))] as Criticality);
}
/** A competency without a required level defaults to 3 (Practitioner) — flagged. */
export const DEFAULT_COMP_REQUIRED = 3;

// --------------------------------------------------------------------------- interventions & scheduling
export const INTERVENTIONS = [tx("Formal training"), tx("Coaching + on-the-job"), tx("On-the-job + mentoring"), tx("Coaching"), tx("Self-paced e-learning")] as const;
export type Intervention = (typeof INTERVENTIONS)[number];

/** §6.9 default intervention: competency → coaching + OJT; skill with required 4 → formal; other skill → OJT + mentoring. */
export function defaultIntervention(kind: "skill" | "competency", required: number): Intervention {
  if (kind === "competency") return "Coaching + on-the-job";
  return required >= 4 ? "Formal training" : "On-the-job + mentoring";
}

/** §6.11 cost category from an intervention string ("formal" → formal, "coaching" → coaching, else OJT). */
export function costCategory(intervention: string | null | undefined): "formal" | "coaching" | "ojt" {
  const v = (intervention || "").toLowerCase();
  if (v.includes("formal")) return "formal";
  if (v.includes("coaching")) return "coaching";
  return "ojt";
}

/** §6.10 default step duration (days). */
export function stepDuration(intervention: string, s: OrgSettings["stepDays"] = DEFAULT_SETTINGS.stepDays): number {
  const v = intervention.toLowerCase();
  if (v.includes("formal")) return s.formal;
  if (v.includes("coaching") && v.includes("on-the-job")) return s.coachOjt;
  if (v.includes("mentoring")) return s.ojtMentor;
  if (v.includes("coaching")) return s.coaching;
  return s.selfPaced;
}

/** §6.9 individual priority → suggested start quarter (≥6 Q1, 4–5.9 Q2, 2.5–3.9 Q3, <2.5 Q4). */
export function quarterForPriority(p: number, cuts: [number, number, number] = DEFAULT_SETTINGS.quarterCuts): "Q1" | "Q2" | "Q3" | "Q4" {
  if (p >= cuts[0]) return "Q1";
  if (p >= cuts[1]) return "Q2";
  if (p >= cuts[2]) return "Q3";
  return "Q4";
}

// --------------------------------------------------------------------------- display helpers
/** "2.5 (Working+)" — numeric and level name. */
export function levelWithName(n: number | null | undefined): string {
  if (n == null) return "—";
  const v = Math.round(n * 10) / 10;
  const half = Math.abs((v % 1) - 0.5) < 1e-9;
  const name = half ? (LEVEL_NAME[Math.floor(v)] || LEVEL_NAME[1]) + "+" : LEVEL_NAME[Math.round(v)] || LEVEL_NAME[1];
  return `${v} (${name})`;
}
/** Bands display as "<code> · <name>" wherever level is shown or filtered. */
export function bandLabel(code: string | null | undefined, name?: string | null): string {
  if (!code) return "—";
  return name && name !== code ? `${code} · ${name}` : code;
}

// --------------------------------------------------------------------------- activity areas (§10.3)
export const ACTIVITY_AREAS = [
  tx("Setup"), tx("Data Import"), tx("Framework"), tx("Survey"), tx("Assessment"), tx("Calibration"), tx("Focus Groups"), tx("Consolidation"),
  tx("TNI"), tx("Development Plans"), tx("Learning Paths"), tx("Roadmap"), tx("Budget"), tx("Calendar"), tx("Report"), tx("Services"), tx("AI"), tx("Access"),
] as const;
export type ActivityArea = (typeof ACTIVITY_AREAS)[number];
