// Weighted TNA (BRD §6.9) + Non-Training Interventions (§6.9a). Ranks needs by importance of the
// skills gap only (formula §2.4). Contradicted (process/tooling) gaps are held out of training.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeEmployeeGaps, aggregateByItem, priorityScore, priorityBand, perceptionRows, domainGaps, type ItemGap, type EmployeeGap } from "@/lib/analysis/gaps";
import { defaultIntervention } from "@/lib/rules";
import { cohortLoader } from "@/lib/fgd/cohort";
import { parseList, themeConcerns } from "@/lib/fgd/rules";
import { tx } from "@/lib/i18n/config";

export interface RankedNeed extends ItemGap {
  score: number;
  band: "High" | "Medium" | "Low";
  bandCls: string;
  triangulation: string | null;
  interventionType: string;
  /** v2.1 §6.9: item had no criticality (skill → domain → C2) / competency had no required level (→ 3). */
  criticalityDefaulted: boolean;
  requiredDefaulted: boolean;
}

export interface NonTrainingItem {
  themeId: string; name: string; rootCause: string; surveyRead: string | null; fgdFinding: string | null;
  recommendedAction: string; route: string; evidence: string | null;
  /** v2.1: Process | Tooling | Organisational — the routing class behind action + route. */
  routeClass: "Process" | "Tooling" | "Organisational";
}

/**
 * §6.9 default intervention (shared rule, lib/rules): competency → Coaching + on-the-job; skill with
 * required level 4 → Formal training; other skill → On-the-job + mentoring. Editable per need downstream.
 * The item's required level is the (rounded) average across the roles that require it.
 */
export function classifyIntervention(item: Pick<ItemGap, "itemType" | "avgRequired">): string {
  return defaultIntervention(item.itemType, Math.round(item.avgRequired));
}

/** Which items carry a defaulted criticality / required level on any record (flagged, never silent — decision 9). */
function defaultedFlags(gaps: EmployeeGap[]): Map<string, { crit: boolean; req: boolean }> {
  const m = new Map<string, { crit: boolean; req: boolean }>();
  for (const g of gaps) {
    const k = `${g.itemType}:${g.itemKey}`;
    const f = m.get(k) || { crit: false, req: false };
    f.crit ||= g.criticalityDefaulted; f.req ||= g.requiredDefaulted;
    m.set(k, f);
  }
  return m;
}

/**
 * Decision 2 (cohort-level attribution): a confirmed Contradicts theme holds an item out of training
 * only for the people it concerns (its affected departments / roles / levels, else the departments of
 * the groups that raised it) — not organisation-wide. Returns the gap records still eligible.
 */
export async function withoutHeldNeeds(organisationId: string, gaps: EmployeeGap[]): Promise<EmployeeGap[]> {
  const held = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: "Contradicts", linkedItemKey: { not: null } } });
  if (!held.length) return gaps;
  const cohortOf = await cohortLoader(organisationId);
  const rules = held.map((t) => ({
    key: t.linkedItemKey as string,
    cohort: { departments: parseList(t.affectedDepartmentsJson), roles: parseList(t.affectedRolesJson), levels: parseList(t.affectedLevelsJson) },
    fallback: cohortOf(t).departments,
  }));
  return gaps.filter((g) => !rules.some((r) => r.key === g.itemKey && themeConcerns(r.cohort, { department: g.department, role: g.role, level: g.level }, r.fallback)));
}

export async function computeRankedNeeds(organisationId: string, preGaps?: EmployeeGap[]): Promise<RankedNeed[]> {
  const gaps = await withoutHeldNeeds(organisationId, preGaps ?? (await computeEmployeeGaps(organisationId)));
  const items = aggregateByItem(gaps).filter((i) => i.gap > 0);
  const flags = defaultedFlags(gaps);
  const tags = new Map(
    (await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: { not: null }, linkedItemKey: { not: null } } }))
      .map((t) => [t.linkedItemKey as string, t.surveyRelation as string])
  );

  const scored = items
    .map((i) => ({ item: i, score: priorityScore(i.gap, i.criticality, i.headcount) }));
  const maxScore = Math.max(1, ...scored.map((s) => s.score));

  return scored
    .map(({ item: i, score }) => {
      const band = priorityBand(score, true, maxScore); // relative to this cycle's top score
      const f = flags.get(`${i.itemType}:${i.itemKey}`);
      return {
        ...i, score: Math.round(score * 10) / 10, band: band.t, bandCls: band.cls, triangulation: tags.get(i.itemKey) ?? null,
        interventionType: classifyIntervention(i), criticalityDefaulted: !!f?.crit, requiredDefaulted: !!f?.req,
      };
    })
    .sort((a, b) => b.score - a.score);
}

// §6.9a default action + route by root cause (v2.1). Only Process and Tooling have their own lever;
// every other cause (Staffing or capacity, Leadership or culture, External, …) is an organisational
// intervention routed to OD consulting — previously every non-Tooling cause was mis-routed as Process.
const ROUTE: Record<NonTrainingItem["routeClass"], { route: string; action: string }> = {
  Process: { route: tx("OD consulting / line management or the process owner"), action: tx("Process / role-clarity action — define expectations, cadence or ownership.") },
  Tooling: { route: tx("IT / systems owner"), action: tx("Tooling / systems fix — the capability exists but the tools don't support it.") },
  Organisational: { route: tx("OD consulting"), action: tx("Organisational intervention.") },
};

export function routeClassFor(rootCause: string | null | undefined): NonTrainingItem["routeClass"] {
  const c = (rootCause || "").toLowerCase();
  if (/tool|system/.test(c)) return "Tooling";
  if (/process/.test(c)) return "Process";
  return "Organisational";
}

export async function computeNonTraining(organisationId: string): Promise<NonTrainingItem[]> {
  const themes = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: "Contradicts" } });
  return themes.map((t) => {
    const routeClass = routeClassFor(t.rootCause);
    const r = ROUTE[routeClass];
    let obs: string[] = [];
    try { obs = t.evidenceJson ? (JSON.parse(t.evidenceJson) as string[]) : []; } catch { obs = []; }
    return {
      themeId: t.id, name: t.name, rootCause: t.rootCause || "Organisational", routeClass,
      surveyRead: t.surveyFinding, fgdFinding: t.focusGroupFinding ?? t.linkedItemName,
      recommendedAction: r.action, route: r.route, evidence: obs[0] ?? null,
    };
  });
}

/** §6.9a summary: total flagged + counts by root cause. */
export function nonTrainingSummary(items: NonTrainingItem[]): { total: number; byCause: { cause: string; n: number }[] } {
  return { total: items.length, byCause: tally(items.map((i) => i.rootCause)).map(({ k, n }) => ({ cause: k, n })) };
}

export interface TnaReportData {
  headline: { avgGap: number; materialGaps: number; c1Count: number; totalNeeds: number; assessed: number; heldCount: number; netNewCount: number };
  /** Self-vs-manager distribution (% of paired ratings). A data-quality / self-awareness signal,
   *  not a training need — it never enters the gap-importance ranking (BRD v2.0 §2.2). */
  perceptionDist: { over: number; under: number; aligned: number };
  workforce: { byDept: { k: string; n: number }[]; byLevel: { k: string; n: number }[]; total: number };
  ranked: RankedNeed[];
  perception: ReturnType<typeof perceptionRows> extends Promise<infer T> ? T : ReturnType<typeof perceptionRows>;
  domainGap: { domain: string; gap: number }[];
  triangulation: { direction: string; name: string; item: string; rootCause: string }[];
  nonTraining: NonTrainingItem[];
  /** v2.1 §6.9a: total flagged and counts by root cause. */
  nonTrainingSummary: ReturnType<typeof nonTrainingSummary>;
}

export async function computeTnaReport(organisationId: string): Promise<TnaReportData> {
  const gaps = await computeEmployeeGaps(organisationId);
  const ranked = await computeRankedNeeds(organisationId, gaps);
  const employees = await prisma.employee.findMany({ where: { organisationId, active: true }, select: { department: true, jobLevel: true } });
  const themes = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: { not: null } } });

  const nonTraining = await computeNonTraining(organisationId);
  const byDept = tally(employees.map((e) => e.department ?? "—"));
  const byLevel = tally(employees.map((e) => e.jobLevel ?? "—"));
  const withGap = gaps.filter((g) => g.gap > 0);
  const avgGap = withGap.length ? round1(withGap.reduce((a, g) => a + g.gap, 0) / withGap.length) : 0;
  const paired = gaps.filter((g) => g.perception != null);
  const pct = (n: number) => (paired.length ? Math.round((n / paired.length) * 100) : 0);
  const over = paired.filter((g) => (g.perception ?? 0) > 0).length;
  const under = paired.filter((g) => (g.perception ?? 0) < 0).length;

  return {
    headline: {
      avgGap, materialGaps: ranked.filter((r) => r.gap >= 0.8).length, c1Count: ranked.filter((r) => r.criticality === "C1").length, totalNeeds: ranked.length,
      assessed: new Set(gaps.map((g) => g.employeeId)).size,
      heldCount: themes.filter((t) => t.surveyRelation === "Contradicts").length,
      netNewCount: themes.filter((t) => t.surveyRelation === "Extends").length,
    },
    perceptionDist: { over: pct(over), under: pct(under), aligned: pct(paired.length - over - under) },
    workforce: { byDept, byLevel, total: employees.length },
    ranked,
    perception: perceptionRows(gaps).slice(0, 8),
    domainGap: domainGaps(gaps),
    triangulation: themes.map((t) => ({ direction: t.surveyRelation!, name: t.name, item: t.linkedItemName, rootCause: t.rootCause })),
    nonTraining,
    nonTrainingSummary: nonTrainingSummary(nonTraining),
  };
}

function tally(vals: string[]): { k: string; n: number }[] {
  const m = new Map<string, number>();
  vals.forEach((v) => m.set(v || "—", (m.get(v || "—") || 0) + 1));
  return [...m.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n);
}
const round1 = (n: number) => Math.round(n * 10) / 10;
