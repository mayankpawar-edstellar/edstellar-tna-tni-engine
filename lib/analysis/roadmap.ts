// Roadmap sequencer + Budget & allocation (BRD v2.1 §6.11).
// Lifecycle: Draft → Constrained → Approved & locked (RoadmapPlan). Constraints (cycle window, labelled
// blackout windows, trainer-available-from, budget phasing, per-quarter capacity, max programmes per
// quarter) live in RoadmapPlan.constraintsJson. The four quarters split the cycle window into equal
// periods; a quarter overlapping a blackout, or starting before the trainer-available date, is blocked
// (with its reason) and receives no programmes. Programmes are placed by priority into open quarters up
// to the max per quarter, overflow to the LAST open quarter; manual moves (TniProgramme.quarterOverride)
// are honoured unless they point at a blocked quarter. Quarter costs come from the Budget & allocation
// figures (decision 10). Only TNI programmes sent to the roadmap (Organisation.tniSentToRoadmapAt) appear.
// All dates are handled as UTC calendar days ("YYYY-MM-DD").
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getProgrammes } from "@/lib/analysis/tni";
import { getOrgSettings } from "@/lib/settings";
import { costCategory, type OrgSettings } from "@/lib/rules";
import { translate, tx, type TFn } from "@/lib/i18n/config";

export interface Blackout { start: string; end: string; label: string }
export type Phasing = "even" | "front" | "back";
export interface RoadmapConstraints {
  cycleStart: string;
  cycleEnd: string;
  blackouts: Blackout[];
  trainerFrom: string | null;
  phasing: Phasing;
  capacity: number;
  maxPerQuarter: number;
}
export type RoadmapProgramme = Awaited<ReturnType<typeof getProgrammes>>[number] & { moved: boolean; quarter: string };
export interface RoadmapQuarter {
  key: string; // Q1..Q4
  label: string; // "Q1 · 1 Jan – 31 Mar 2027"
  start: string; // YYYY-MM-DD
  end: string;
  blocked: boolean;
  reason: string | null; // blackout label(s) or "before trainer availability"
  progs: RoadmapProgramme[];
}
export type RoadmapStatus = "draft" | "constrained" | "locked";

export const QUARTER_KEYS = ["Q1", "Q2", "Q3", "Q4"] as const;
export const PHASING_SPLIT: Record<Phasing, [number, number, number, number]> = {
  even: [0.25, 0.25, 0.25, 0.25],
  front: [0.4, 0.3, 0.2, 0.1],
  back: [0.1, 0.2, 0.3, 0.4],
};
export const BEFORE_TRAINER = "before trainer availability";

// ------------------------------------------------------------------ date helpers (UTC days)
const DAY = 86_400_000;
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const parseDay = (s: string) => new Date(s.slice(0, 10) + "T00:00:00Z");
export const addDays = (s: string, n: number) => isoDay(new Date(parseDay(s).getTime() + n * DAY));
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / DAY);
const validDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(parseDay(s).getTime());

/** Default cycle window: Organisation.cycleStart/End, else next calendar year. */
export function cycleWindow(org: { cycleStart: Date | null; cycleEnd: Date | null }): { start: string; end: string } {
  const y = new Date().getUTCFullYear() + 1;
  const start = org.cycleStart ? isoDay(org.cycleStart) : `${y}-01-01`;
  const s = parseDay(start);
  const end = org.cycleEnd ? isoDay(org.cycleEnd) : addDays(isoDay(new Date(Date.UTC(s.getUTCFullYear() + 1, s.getUTCMonth(), s.getUTCDate()))), -1);
  return { start, end };
}

export function defaultConstraints(org: { cycleStart: Date | null; cycleEnd: Date | null }, s: OrgSettings): RoadmapConstraints {
  const w = cycleWindow(org);
  return { cycleStart: w.start, cycleEnd: w.end, blackouts: [], trainerFrom: null, phasing: "even", capacity: s.roadmap.quarterCapacity, maxPerQuarter: s.roadmap.maxPerQuarter };
}

/** Parse stored constraints over the defaults; drops malformed blackout rows. */
export function parseConstraints(json: string | null | undefined, defaults: RoadmapConstraints): RoadmapConstraints {
  let raw: Partial<RoadmapConstraints> = {};
  try { raw = json ? JSON.parse(json) : {}; } catch { raw = {}; }
  const blackouts = Array.isArray(raw.blackouts)
    ? raw.blackouts.filter((b) => b && validDay(b.start) && validDay(b.end)).map((b) => ({ start: b.start, end: b.end, label: String(b.label || "Blackout") }))
    : defaults.blackouts;
  return {
    cycleStart: validDay(raw.cycleStart) ? raw.cycleStart : defaults.cycleStart,
    cycleEnd: validDay(raw.cycleEnd) ? raw.cycleEnd : defaults.cycleEnd,
    blackouts,
    trainerFrom: validDay(raw.trainerFrom) ? raw.trainerFrom : null,
    phasing: raw.phasing === "front" || raw.phasing === "back" ? raw.phasing : "even",
    capacity: Number(raw.capacity) > 0 ? Math.round(Number(raw.capacity)) : defaults.capacity,
    maxPerQuarter: Number(raw.maxPerQuarter) >= 1 ? Math.round(Number(raw.maxPerQuarter)) : defaults.maxPerQuarter,
  };
}

/** Validation for an Apply-constraints request; returns an error message or null. */
export function validateConstraints(c: RoadmapConstraints, t: TFn = (en, v) => translate({}, en, v)): string | null {
  if (daysBetween(c.cycleStart, c.cycleEnd) < 27) return t("The cycle window must end at least four weeks after it starts.");
  for (const b of c.blackouts) {
    if (!b.label.trim()) return t("Every blackout window needs a label.");
    if (b.end < b.start) return t("Blackout \"{label}\" ends before it starts.", { label: b.label });
  }
  if (c.capacity < 1) return t("Per-quarter capacity must be at least 1.");
  if (c.maxPerQuarter < 1) return t("Maximum programmes per quarter must be at least 1.");
  return null;
}

const fmtDay = (s: string, withYear = false) => parseDay(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

/** The four equal periods of the cycle window, with blocked flag + reason. */
export function cycleQuarters(c: Pick<RoadmapConstraints, "cycleStart" | "cycleEnd" | "blackouts" | "trainerFrom">): Omit<RoadmapQuarter, "progs">[] {
  const total = daysBetween(c.cycleStart, c.cycleEnd) + 1;
  // Month-aligned split when the window is whole months divisible by four (e.g. Jan–Dec → 3 months each);
  // otherwise an equal split by days.
  const s0 = parseDay(c.cycleStart), e0 = parseDay(c.cycleEnd);
  const months = (e0.getUTCFullYear() - s0.getUTCFullYear()) * 12 + e0.getUTCMonth() - s0.getUTCMonth() + 1;
  const wholeMonths = s0.getUTCDate() === 1 && parseDay(addDays(c.cycleEnd, 1)).getUTCDate() === 1 && months % 4 === 0;
  const monthStart = (k: number) => isoDay(new Date(Date.UTC(s0.getUTCFullYear(), s0.getUTCMonth() + k, 1)));
  return QUARTER_KEYS.map((key, i) => {
    const start = wholeMonths ? monthStart((months / 4) * i) : addDays(c.cycleStart, Math.round((total * i) / 4));
    const end = wholeMonths ? addDays(monthStart((months / 4) * (i + 1)), -1) : addDays(c.cycleStart, Math.round((total * (i + 1)) / 4) - 1);
    const hits = c.blackouts.filter((b) => b.start <= end && b.end >= start).map((b) => b.label);
    const reasons = [...hits];
    if (c.trainerFrom && start < c.trainerFrom) reasons.push(BEFORE_TRAINER);
    return { key, label: `${key} · ${fmtDay(start)} – ${fmtDay(end, true)}`, start, end, blocked: reasons.length > 0, reason: reasons.length ? reasons.join(" · ") : null };
  });
}

/** Load the roadmap plan (status/version/constraints) with defaults applied. */
export async function loadRoadmapPlan(organisationId: string) {
  const [org, plan, settings] = await Promise.all([
    prisma.organisation.findUnique({ where: { id: organisationId }, select: { cycleStart: true, cycleEnd: true, tniSentToRoadmapAt: true } }),
    prisma.roadmapPlan.findUnique({ where: { organisationId } }),
    getOrgSettings(organisationId),
  ]);
  const defaults = defaultConstraints(org ?? { cycleStart: null, cycleEnd: null }, settings);
  const constraints = parseConstraints(plan?.constraintsJson, defaults);
  const status = ((plan?.status as RoadmapStatus) || "draft") as RoadmapStatus;
  return { plan, status, constraints, defaults, settings, sentFromTni: org?.tniSentToRoadmapAt ?? null };
}

export interface ComputedRoadmap {
  quarters: RoadmapQuarter[];
  unplaced: RoadmapProgramme[]; // every quarter blocked
  moved: number;
  blackouts: Blackout[];
  constraints: RoadmapConstraints;
  status: RoadmapStatus;
  sentFromTni: Date | null;
}

export async function computeRoadmap(organisationId: string): Promise<ComputedRoadmap> {
  const { status, constraints, sentFromTni } = await loadRoadmapPlan(organisationId);
  const quarters: RoadmapQuarter[] = cycleQuarters(constraints).map((q) => ({ ...q, progs: [] }));
  const empty = { quarters, unplaced: [], moved: 0, blackouts: constraints.blackouts, constraints, status, sentFromTni };
  if (!sentFromTni) return empty; // TNI not yet sent to the roadmap

  const [programmes, overrides] = await Promise.all([
    getProgrammes(organisationId),
    prisma.tniProgramme.findMany({ where: { organisationId }, select: { id: true, quarterOverride: true } }),
  ]);
  const byKey = new Map(quarters.map((q) => [q.key, q]));
  const open = quarters.filter((q) => !q.blocked);
  const ov = new Map(overrides.map((o) => [o.id, o.quarterOverride]));
  const sorted = [...programmes].sort((a, b) => b.priority - a.priority);
  const auto: typeof sorted = [];
  const unplaced: RoadmapProgramme[] = [];
  let moved = 0;

  // 1) manual moves go to their chosen quarter — never into a blocked one.
  for (const p of sorted) {
    const q = byKey.get(ov.get(p.id) ?? "");
    if (q && !q.blocked) { q.progs.push({ ...p, moved: true, quarter: q.key }); moved++; }
    else auto.push(p);
  }
  // 2) the rest by priority into open quarters up to the cap, overflow to the last open quarter.
  for (const p of auto) {
    if (!open.length) { unplaced.push({ ...p, moved: false, quarter: "" }); continue; }
    const q = open.find((x) => x.progs.length < constraints.maxPerQuarter) ?? open[open.length - 1];
    q.progs.push({ ...p, moved: false, quarter: q.key });
  }
  for (const q of quarters) q.progs.sort((a, b) => b.priority - a.priority);
  return { quarters, unplaced, moved, blackouts: constraints.blackouts, constraints, status, sentFromTni };
}

// ------------------------------------------------------------------ Budget & allocation
export interface BudgetRates { formal: number; coaching: number; ojt: number; assessment: number; vendor: number } // thousands per head
export const RATE_LABELS: Record<keyof BudgetRates, string> = {
  formal: tx("Formal training"), coaching: tx("Coaching"), ojt: tx("On-the-job"), assessment: tx("Assessment"), vendor: tx("Vendor / logistics"),
};
export interface BudgetLine { id: string; name: string; category: "formal" | "coaching" | "ojt"; headcount: number; departments: string[]; funded: boolean; override: number | null; computed: number; cost: number; quarter: string | null; criticality: string; priority: number }
export interface BudgetSummary {
  rates: BudgetRates;
  pot: number; potMin: number; potMax: number; // full currency units
  population: number;
  lines: BudgetLine[];
  orgWide: { key: "assessment" | "vendor"; label: string; rate: number; cost: number }[];
  programmeTotal: number;
  allocated: number;
  remaining: number; // negative = over budget
  byIntervention: { category: string; cost: number }[];
  byDepartment: { department: string; cost: number }[];
  byQuarter: Record<string, number>;
}

/** Budget row resolved over OrgSettings.budget (pot/bounds stored in full currency, rates in thousands). */
export async function loadBudgetConfig(organisationId: string, settings?: OrgSettings) {
  const s = settings ?? (await getOrgSettings(organisationId));
  const row = await prisma.budget.findUnique({ where: { organisationId } });
  let rates: BudgetRates = { formal: s.budget.formal, coaching: s.budget.coaching, ojt: s.budget.ojt, assessment: s.budget.assessment, vendor: s.budget.vendor };
  if (row?.ratesJson) { try { rates = { ...rates, ...JSON.parse(row.ratesJson) }; } catch { /* keep defaults */ } }
  const potMin = row?.potMin ?? s.budget.potMin * 1000;
  const potMax = row?.potMax ?? s.budget.potMax * 1000;
  const pot = row ? row.totalPot : s.budget.pot * 1000;
  return { rates, pot, potMin, potMax, row };
}

/** Pure budget maths — programme cost = rate(category) × headcount, org-wide lines on total population. */
export function computeBudgetFigures(input: {
  rates: BudgetRates; pot: number; potMin: number; potMax: number; population: number; departments: string[];
  programmes: { id: string; name: string; interventionType: string | null; headcount: number; audience: string[]; funded: boolean; costOverride: number | null; quarter: string | null; criticality: string; priority: number }[];
}): BudgetSummary {
  const { rates, population } = input;
  const allDepts = input.departments.length ? input.departments : ["Unassigned"];
  const lines: BudgetLine[] = input.programmes.map((p) => {
    const category = costCategory(p.interventionType);
    const computed = rates[category] * 1000 * p.headcount;
    const cost = !p.funded ? 0 : p.costOverride != null ? p.costOverride : computed;
    const departments = p.audience.filter(Boolean).length ? [...new Set(p.audience.filter(Boolean))] : allDepts;
    return { id: p.id, name: p.name, category, headcount: p.headcount, departments, funded: p.funded, override: p.costOverride, computed, cost, quarter: p.quarter, criticality: p.criticality, priority: p.priority };
  });
  const orgWide = (["assessment", "vendor"] as const).map((key) => ({ key, label: RATE_LABELS[key], rate: rates[key], cost: rates[key] * 1000 * population }));
  const programmeTotal = lines.reduce((a, l) => a + l.cost, 0);
  const orgTotal = orgWide.reduce((a, l) => a + l.cost, 0);
  const allocated = programmeTotal + orgTotal;

  const byInt = new Map<string, number>();
  for (const l of lines) byInt.set(RATE_LABELS[l.category], (byInt.get(RATE_LABELS[l.category]) ?? 0) + l.cost);
  for (const o of orgWide) byInt.set(o.label, (byInt.get(o.label) ?? 0) + o.cost);

  const dept = new Map<string, number>(allDepts.map((d) => [d, 0]));
  for (const l of lines) for (const d of l.departments) dept.set(d, (dept.get(d) ?? 0) + l.cost / l.departments.length);
  for (const d of allDepts) dept.set(d, (dept.get(d) ?? 0) + orgTotal / allDepts.length);

  const byQuarter: Record<string, number> = {};
  for (const l of lines) if (l.quarter) byQuarter[l.quarter] = (byQuarter[l.quarter] ?? 0) + l.cost;

  return {
    rates, pot: input.pot, potMin: input.potMin, potMax: input.potMax, population, lines, orgWide, programmeTotal, allocated,
    remaining: input.pot - allocated,
    byIntervention: [...byInt.entries()].map(([category, cost]) => ({ category, cost })),
    byDepartment: [...dept.entries()].map(([department, cost]) => ({ department, cost })).sort((a, b) => b.cost - a.cost),
    byQuarter,
  };
}

/** Budget & allocation for the programmes on the roadmap (quarter = placement). */
export async function computeBudget(organisationId: string, roadmap?: ComputedRoadmap): Promise<BudgetSummary> {
  const rm = roadmap ?? (await computeRoadmap(organisationId));
  const cfg = await loadBudgetConfig(organisationId);
  const placed = [...rm.quarters.flatMap((q) => q.progs), ...rm.unplaced];
  const [extra, population, depts] = await Promise.all([
    prisma.tniProgramme.findMany({ where: { organisationId, id: { in: placed.map((p) => p.id) } }, select: { id: true, funded: true, costOverride: true } }),
    prisma.employee.count({ where: { organisationId, active: true } }),
    prisma.employee.findMany({ where: { organisationId, active: true, department: { not: null } }, select: { department: true }, distinct: ["department"] }),
  ]);
  const ex = new Map(extra.map((e) => [e.id, e]));
  return computeBudgetFigures({
    rates: cfg.rates, pot: cfg.pot, potMin: cfg.potMin, potMax: cfg.potMax, population,
    departments: depts.map((d) => d.department as string).sort(),
    programmes: placed.map((p) => ({
      id: p.id, name: p.name, interventionType: p.interventionType, headcount: p.headcount, audience: p.audience,
      funded: ex.get(p.id)?.funded ?? true, costOverride: ex.get(p.id)?.costOverride ?? null, quarter: p.quarter || null,
      criticality: p.criticality, priority: p.priority,
    })),
  });
}

/** "v2.0" style label for the integer roadmap version. */
export const roadmapVersionLabel = (v: number) => `v${v}.0`;
