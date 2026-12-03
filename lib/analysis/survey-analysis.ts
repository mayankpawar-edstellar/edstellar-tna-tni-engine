// Survey Analysis (BRD §6.5, v2.1) — the survey's first-cut findings and the gaps-to-probe agenda that
// designs the focus groups. Gap = required − current, current on the org anchor (Manager by default,
// calibrated values first — computeEmployeeGaps). Material gap ≥ 0.8. Top flagged gaps use the §2.4
// aggregate priority (gap × criticality weight × headcount, decision 5). Perception gap = % of
// employees whose self rating exceeds their manager rating. Coverage: well-covered ≥ 70 %; below
// 60 % findings are low-confidence and do not drive spend.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeEmployeeGaps, aggregateByItem, domainGaps, priorityScore, getGapAnchor, type ItemGap, type EmployeeGap } from "@/lib/analysis/gaps";
import { inScopeEmployees } from "@/lib/survey/cycle";
import type { GapAnchor } from "@/lib/rules";
import { translate, tx, type TFn } from "@/lib/i18n/config";

// Probe reasons are stored and compared in English; shown with t(reason).
export const PROBE_REASON_LABELS = [tx("largest C1"), tx("broad or ambiguous"), tx("suspected tooling or process"), tx("high perception gap")];
const EN: TFn = (en, v) => translate({}, en, v);

export const MATERIAL_GAP = 0.8;
export const WELL_COVERED_PCT = 70;
export const LOW_CONFIDENCE_PCT = 60;
export const TOP_GAPS = 8;

export type ProbeReason = "largest C1" | "broad or ambiguous" | "suspected tooling or process" | "high perception gap";

/** One focus-group probe question with its source finding and selection reason. */
export interface ProbeItem {
  question: string;
  item: string; // source finding: item name …
  name: string; // (alias of `item`, kept for existing readers)
  itemType: "skill" | "competency";
  itemKey: string;
  domain: string | null;
  gap: number;
  criticality: string;
  headcount: number;
  reason: ProbeReason;
  why: ProbeReason; // (alias of `reason`)
}

/** Shape saved to Survey.agendaJson by "Take agenda to focus groups" (read by the FGD module). */
export interface AgendaItem { question: string; item: string; itemType: "skill" | "competency"; itemKey: string; gap: number; criticality: string; headcount: number; reason: ProbeReason }

export interface TopGap extends ItemGap { priority: number; department: string; departmentCount: number }
export interface DeptCoverage { department: string; n: number; responded: number; pct: number; wellCovered: boolean; lowConfidence: boolean }

export interface SurveyAnalysis {
  hasData: boolean;
  anchor: GapAnchor;
  quality: {
    selfPct: number; mgrPct: number; deptsWellCovered: number; deptsTotal: number;
    perceptionPct: number; perceptionEmployees: number; pairedEmployees: number;
    lowCoverageDepts: string[]; // < 60 %: low-confidence, do not drive spend
    coverage: DeptCoverage[];
  };
  headline: { avgGap: number; materialGaps: number; c1Count: number; domainGap: { domain: string; gap: number }[] };
  topGaps: TopGap[];
  probe: ProbeItem[];
  agendaSentAt: string | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const prio = (i: ItemGap) => priorityScore(i.gap, i.criticality, i.headcount);

/** `t` translates the probe questions for display; omit it (English) when the result is stored. */
export async function computeSurveyAnalysis(organisationId: string, t: TFn = EN): Promise<SurveyAnalysis> {
  const anchor = await getGapAnchor(organisationId);
  const gaps = await computeEmployeeGaps(organisationId, { anchor });
  const employees = await inScopeEmployees(organisationId);
  const survey = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });

  const empty: SurveyAnalysis = {
    hasData: false, anchor,
    quality: { selfPct: 0, mgrPct: 0, deptsWellCovered: 0, deptsTotal: 0, perceptionPct: 0, perceptionEmployees: 0, pairedEmployees: 0, lowCoverageDepts: [], coverage: [] },
    headline: { avgGap: 0, materialGaps: 0, c1Count: 0, domainGap: [] },
    topGaps: [], probe: [], agendaSentAt: survey?.agendaSentAt?.toISOString() ?? null,
  };
  if (!survey || gaps.length === 0) return empty;

  // --- Response & data quality ---
  const responses = await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, status: "submitted" }, select: { employeeId: true, raterType: true } });
  const selfSet = new Set(responses.filter((r) => r.raterType === "self").map((r) => r.employeeId));
  const mgrSet = new Set(responses.filter((r) => r.raterType === "manager").map((r) => r.employeeId));
  const total = employees.length || 1;
  const withMgr = employees.filter((e) => e.managerId);
  const selfPct = Math.round((employees.filter((e) => selfSet.has(e.id)).length / total) * 100);
  const mgrPct = withMgr.length ? Math.round((withMgr.filter((e) => mgrSet.has(e.id)).length / withMgr.length) * 100) : 0;

  // Coverage by department: share of the department's in-scope employees with a submitted response
  // (self, or manager where self is off). Well-covered ≥ 70 %; < 60 % low-confidence.
  const responded = (id: string) => (survey.selfEnabled ? selfSet.has(id) : mgrSet.has(id));
  const deptTotals = new Map<string, { n: number; done: number }>();
  employees.forEach((e) => { const d = e.department || "—"; const r = deptTotals.get(d) || { n: 0, done: 0 }; r.n++; if (responded(e.id)) r.done++; deptTotals.set(d, r); });
  const coverage: DeptCoverage[] = [...deptTotals.entries()].map(([department, r]) => {
    const pct = r.n ? Math.round((r.done / r.n) * 100) : 0;
    return { department, n: r.n, responded: r.done, pct, wellCovered: pct >= WELL_COVERED_PCT, lowConfidence: pct < LOW_CONFIDENCE_PCT };
  }).sort((a, b) => a.pct - b.pct);
  const lowCoverageDepts = coverage.filter((c) => c.lowConfidence).map((c) => c.department);
  const deptsWellCovered = coverage.filter((c) => c.wellCovered).length;

  // Perception gap = % of employees whose (mean) self rating exceeds their (mean, original) manager rating.
  const perEmp = new Map<string, { self: number; mgr: number; n: number }>();
  gaps.forEach((g) => {
    if (g.self == null || g.managerOriginal == null) return;
    const x = perEmp.get(g.employeeId) || { self: 0, mgr: 0, n: 0 };
    x.self += g.self; x.mgr += g.managerOriginal; x.n++; perEmp.set(g.employeeId, x);
  });
  const pairedEmployees = perEmp.size;
  const perceptionEmployees = [...perEmp.values()].filter((x) => x.self / x.n > x.mgr / x.n + 1e-9).length;
  const perceptionPct = pairedEmployees ? Math.round((perceptionEmployees / pairedEmployees) * 100) : 0;

  // --- Headline ---
  const items = aggregateByItem(gaps);
  const material = items.filter((i) => i.gap >= MATERIAL_GAP);
  const avgGap = round1(gaps.reduce((a, g) => a + g.gap, 0) / gaps.length);
  const c1Count = items.filter((i) => i.criticality === "C1" && i.gap > 0).length;
  const domainGap = domainGaps(gaps);

  // --- Top flagged gaps: top 8 by §2.4 aggregate priority (gap × criticality weight × headcount) ---
  const topGaps: TopGap[] = items.filter((i) => i.gap > 0)
    .map((i) => ({ ...i, priority: Math.round(prio(i) * 10) / 10, ...mainDept(gaps, i) }))
    .sort((a, b) => b.priority - a.priority || b.gap - a.gap)
    .slice(0, TOP_GAPS);

  // --- Gaps to probe (the FGD agenda) ---
  const probe = pickProbe(items.filter((i) => i.gap > 0), gaps, t);

  return {
    hasData: true, anchor,
    quality: { selfPct, mgrPct, deptsWellCovered, deptsTotal: coverage.length, perceptionPct, perceptionEmployees, pairedEmployees, lowCoverageDepts, coverage },
    headline: { avgGap, materialGaps: material.length, c1Count, domainGap },
    topGaps, probe, agendaSentAt: survey.agendaSentAt?.toISOString() ?? null,
  };
}

/** The department where most people carry this item's gap (+ how many departments are affected). */
function mainDept(gaps: EmployeeGap[], i: ItemGap): { department: string; departmentCount: number } {
  const m = new Map<string, number>();
  gaps.forEach((g) => { if (g.itemType === i.itemType && g.itemKey === i.itemKey && g.gap > 0) m.set(g.department, (m.get(g.department) ?? 0) + 1); });
  const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]);
  return { department: sorted[0]?.[0] ?? "—", departmentCount: sorted.length };
}

const TOOLING = /digital|data|system|tool|software|platform|technolog|automation|analytics|crm|erp|excel|process|compliance|regulat/i;

/** Questions are framed to separate a capability cause from a non-training cause. */
function frameQuestion(i: ItemGap, reason: ProbeReason, t: TFn): string {
  const g = i.headcount === 1
    ? t("{name} (gap {gap}, 1 person)", { name: i.name, gap: i.gap })
    : t("{name} (gap {gap}, {n} people)", { name: i.name, gap: i.gap, n: i.headcount });
  switch (reason) {
    case "largest C1":
      return t("{item} is the largest critical (C1) gap. Is it a genuine capability gap that training would close, or is it driven by coverage, workload or staffing?", { item: g });
    case "suspected tooling or process":
      return t("For {item}: do people lack the skill, or are the tools, data access or process getting in the way of applying it?", { item: g });
    case "high perception gap":
      return t("People rate themselves higher than their managers on {item}. Is the capability really missing, or are expectations of what \"good\" looks like unclear?", { item: g });
    default:
      return t("{item} is broad. Is it one capability gap people could be trained on, or several different causes — unclear expectations, role design or process — that training won't fix?", { item: g });
  }
}

function pickProbe(items: ItemGap[], gaps: EmployeeGap[], t: TFn): ProbeItem[] {
  const chosen: { i: ItemGap; reason: ProbeReason }[] = [];
  const add = (i: ItemGap | undefined, reason: ProbeReason) => { if (i && !chosen.find((c) => c.i.itemType === i.itemType && c.i.itemKey === i.itemKey)) chosen.push({ i, reason }); };
  const byPrio = [...items].sort((a, b) => prio(b) - prio(a));

  // Largest C1 gap.
  add([...items].filter((i) => i.criticality === "C1").sort((a, b) => b.gap - a.gap || b.headcount - a.headcount)[0], "largest C1");
  // Suspected tooling or process: a high-priority item in a digital / data / system / process area.
  add(byPrio.find((i) => TOOLING.test(`${i.domain ?? ""} ${i.name}`) && !chosen.some((c) => c.i.itemKey === i.itemKey)), "suspected tooling or process");
  // High perception gap: the item where self most exceeds the manager's original rating.
  const perc = new Map<string, { s: number; n: number }>();
  gaps.forEach((g) => { if (g.perception == null) return; const k = `${g.itemType}:${g.itemKey}`; const x = perc.get(k) || { s: 0, n: 0 }; x.s += g.perception; x.n++; perc.set(k, x); });
  const highPerc = [...items].map((i) => ({ i, p: perc.get(`${i.itemType}:${i.itemKey}`) })).filter((x) => x.p && x.p.n && x.p.s / x.p.n >= 0.3)
    .sort((a, b) => b.p!.s / b.p!.n - a.p!.s / a.p!.n).map((x) => x.i);
  add(highPerc.find((i) => !chosen.some((c) => c.i.itemKey === i.itemKey)), "high perception gap");
  // Broad or ambiguous: the widest gap (most people; competencies are the classic ambiguous case).
  add([...items].filter((i) => !chosen.some((c) => c.i.itemKey === i.itemKey)).sort((a, b) => b.headcount - a.headcount || (a.itemType === "competency" ? -1 : 1))[0], "broad or ambiguous");
  // Top up to four with the next highest-priority items (broad or ambiguous by default).
  for (const i of byPrio) { if (chosen.length >= 4) break; add(i, i.itemType === "competency" ? "broad or ambiguous" : TOOLING.test(`${i.domain ?? ""} ${i.name}`) ? "suspected tooling or process" : "broad or ambiguous"); }

  return chosen.slice(0, 4).map(({ i, reason }) => ({
    question: frameQuestion(i, reason, t), item: i.name, name: i.name, itemType: i.itemType, itemKey: i.itemKey, domain: i.domain,
    gap: i.gap, criticality: i.criticality, headcount: i.headcount, reason, why: reason,
  }));
}

/** The agenda shape stored on Survey.agendaJson. */
export function toAgenda(probe: ProbeItem[]): AgendaItem[] {
  return probe.map((p) => ({ question: p.question, item: p.item, itemType: p.itemType, itemKey: p.itemKey, gap: p.gap, criticality: p.criticality, headcount: p.headcount, reason: p.reason }));
}
