// Survey Analysis (BRD §6.5) — the survey's first-cut findings and the gaps-to-probe agenda that
// designs the focus groups. Readable summary, not the full interactive gap model.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeEmployeeGaps, aggregateByItem, domainGaps, priorityScore, type ItemGap } from "@/lib/analysis/gaps";

export interface ProbeItem { name: string; domain: string | null; gap: number; criticality: string; headcount: number; question: string; why: string }

export interface SurveyAnalysis {
  hasData: boolean;
  quality: { selfPct: number; mgrPct: number; deptsWellCovered: number; deptsTotal: number; perceptionPct: number; lowCoverageDepts: string[] };
  headline: { avgGap: number; materialGaps: number; c1Count: number; domainGap: { domain: string; gap: number }[] };
  topGaps: ItemGap[];
  probe: ProbeItem[];
}

function frameQuestion(item: ItemGap): { question: string; why: string } {
  const dom = item.domain || "this area";
  if (item.criticality === "C1") return { question: `Is the ${dom} gap in ${item.name} a genuine training need, or a coverage / rota / staffing issue?`, why: "largest C1 gap" };
  if (item.domain && /digital|data/i.test(item.domain)) return { question: `Is the ${item.name} gap about skills, or tools people can't use / weren't trained on?`, why: "tooling suspected" };
  if (item.itemType === "competency" || /leader|manage/i.test(item.name)) return { question: `Is the ${item.name} gap a capability issue, or unclear expectations / process?`, why: "broad, ambiguous cause" };
  return { question: `Does the ${item.name} gap reflect skill, or access to the underlying data / process?`, why: "worth probing" };
}

export async function computeSurveyAnalysis(organisationId: string): Promise<SurveyAnalysis> {
  const gaps = await computeEmployeeGaps(organisationId);
  const employees = await prisma.employee.findMany({ where: { organisationId, active: true }, select: { id: true, department: true, managerId: true } });
  const survey = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });

  const empty: SurveyAnalysis = {
    hasData: false,
    quality: { selfPct: 0, mgrPct: 0, deptsWellCovered: 0, deptsTotal: 0, perceptionPct: 0, lowCoverageDepts: [] },
    headline: { avgGap: 0, materialGaps: 0, c1Count: 0, domainGap: [] },
    topGaps: [], probe: [],
  };
  if (!survey || gaps.length === 0) return empty;

  // --- Response & data quality ---
  const responses = await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, status: "submitted" }, select: { employeeId: true, raterType: true } });
  const selfSet = new Set(responses.filter((r) => r.raterType === "self").map((r) => r.employeeId));
  const mgrSet = new Set(responses.filter((r) => r.raterType === "manager").map((r) => r.employeeId));
  const total = employees.length || 1;
  const mgrEligible = employees.filter((e) => e.managerId).length || 1;
  const selfPct = Math.round((selfSet.size / total) * 100);
  const mgrPct = Math.round((mgrSet.size / mgrEligible) * 100);

  // coverage by dept (share of dept employees with a self response); "covered" = ≥70% responded
  const deptTotals = new Map<string, { n: number; done: number }>();
  employees.forEach((e) => { const d = e.department || "—"; const r = deptTotals.get(d) || { n: 0, done: 0 }; r.n++; if (selfSet.has(e.id)) r.done++; deptTotals.set(d, r); });
  const lowCoverageDepts = [...deptTotals.entries()].filter(([, r]) => r.n && r.done / r.n < 0.7).map(([d]) => d);
  const deptsTotal = deptTotals.size;
  const deptsWellCovered = deptsTotal - lowCoverageDepts.length;

  const withPair = gaps.filter((g) => g.perception != null);
  const perceptionPct = withPair.length ? Math.round((withPair.filter((g) => (g.perception ?? 0) > 0).length / withPair.length) * 100) : 0;

  // --- Headline ---
  const items = aggregateByItem(gaps);
  // Material gap = a shortfall big enough to act on: ≥ 0.8 of a level (manager-anchored).
  const material = items.filter((i) => i.gap >= MATERIAL_GAP);
  const avgGap = round1(gaps.reduce((a, g) => a + g.gap, 0) / gaps.length);
  const c1Count = items.filter((i) => i.criticality === "C1" && i.gap > 0).length;
  const domainGap = domainGaps(gaps);

  // --- Biggest single gaps (gap × criticality × headcount) ---
  const topGaps = [...items].filter((i) => i.gap > 0)
    .sort((a, b) => priorityScore(b.gap, b.criticality, b.headcount) - priorityScore(a.gap, a.criticality, a.headcount))
    .slice(0, 6);

  // --- Gaps to probe (the FGD agenda): biggest, most critical, most surprising ---
  const probeSource = pickProbe(items.filter((i) => i.gap > 0));
  const probe: ProbeItem[] = probeSource.map((i) => { const f = frameQuestion(i); return { name: i.name, domain: i.domain, gap: i.gap, criticality: i.criticality, headcount: i.headcount, question: f.question, why: f.why }; });

  return {
    hasData: true,
    quality: { selfPct, mgrPct, deptsWellCovered, deptsTotal, perceptionPct, lowCoverageDepts },
    headline: { avgGap, materialGaps: material.length, c1Count, domainGap },
    topGaps, probe,
  };
}

function pickProbe(items: ItemGap[]): ItemGap[] {
  const chosen: ItemGap[] = [];
  const add = (i?: ItemGap) => { if (i && !chosen.find((c) => c.itemKey === i.itemKey)) chosen.push(i); };
  add([...items].sort((a, b) => priorityScore(b.gap, b.criticality, b.headcount) - priorityScore(a.gap, a.criticality, a.headcount))[0]); // biggest weighted
  add([...items].filter((i) => i.criticality === "C1").sort((a, b) => b.gap - a.gap)[0]); // most critical
  add([...items].sort((a, b) => b.headcount - a.headcount)[0]); // broadest
  add([...items].sort((a, b) => b.gap - a.gap)[1]); // second biggest raw
  return chosen.slice(0, 4);
}

const round1 = (n: number) => Math.round(n * 10) / 10;
export const MATERIAL_GAP = 0.8;
