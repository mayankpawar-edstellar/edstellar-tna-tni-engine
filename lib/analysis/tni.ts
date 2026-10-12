// TNI (BRD §6.10): cluster deduplicated needs into programme demand items, and consolidate
// self-nominated employee requests into demand.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeRankedNeeds } from "@/lib/analysis/tna";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { CRIT_WEIGHT, type Criticality } from "@/lib/constants";

export const REQ_THRESHOLD = 5; // volume threshold to surface a candidate programme (scaled for localhost)

/** Generate/refresh TNI programme demand items from the ranked needs. */
export async function generateProgrammes(organisationId: string): Promise<number> {
  const ranked = await computeRankedNeeds(organisationId);
  const gaps = await computeEmployeeGaps(organisationId);

  await prisma.tniProgramme.deleteMany({ where: { organisationId } });
  let n = 0;
  for (const need of ranked) {
    // Audience segments = departments carrying the gap.
    const depts = [...new Set(gaps.filter((g) => g.itemType === need.itemType && g.itemKey === need.itemKey && g.gap > 0).map((g) => g.department))];
    await prisma.tniProgramme.create({
      data: {
        organisationId, name: need.name, itemType: need.itemType, itemKey: need.itemKey,
        domain: need.domain, targetLevel: Math.round(need.avgRequired), criticality: need.criticality,
        headcount: need.headcount, priority: need.score, interventionType: need.interventionType,
        audienceJson: JSON.stringify(depts),
      },
    });
    n++;
  }
  return n;
}

export async function getProgrammes(organisationId: string) {
  const rows = await prisma.tniProgramme.findMany({ where: { organisationId }, orderBy: { priority: "desc" } });
  return rows.map((p) => ({
    id: p.id, name: p.name, domain: p.domain, itemType: p.itemType, targetLevel: p.targetLevel,
    criticality: p.criticality, headcount: p.headcount, priority: p.priority, interventionType: p.interventionType,
    audience: p.audienceJson ? (JSON.parse(p.audienceJson) as string[]) : [],
    // Gap severity (the need's average gap) recovered from priority = gap × criticality weight × headcount (§2.4).
    gapSeverity: p.headcount > 0 ? Math.round((p.priority / ((CRIT_WEIGHT[p.criticality as Criticality] ?? 2) * p.headcount)) * 10) / 10 : 0,
  }));
}

export interface ConsolidatedRequest {
  what: string; count: number; departments: string[]; reasons: string[];
  match: "gap" | "netnew" | "individual"; matchTo: string | null; candidate: boolean;
}

/** Consolidate employee development requests into demand items (many-people-same-need). */
export async function consolidateRequests(organisationId: string): Promise<ConsolidatedRequest[]> {
  const survey = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  if (!survey) return [];
  const requests = await prisma.devRequest.findMany({ where: { surveyId: survey.id } });
  const employees = await prisma.employee.findMany({ where: { organisationId }, select: { id: true, department: true } });
  const deptOf = new Map(employees.map((e) => [e.id, e.department]));
  const ranked = await computeRankedNeeds(organisationId);

  const map = new Map<string, { what: string; count: number; depts: Set<string>; reasons: string[] }>();
  for (const r of requests) {
    const key = r.what.trim().toLowerCase();
    const e = map.get(key) || { what: r.what.trim(), count: 0, depts: new Set<string>(), reasons: [] };
    e.count++;
    const d = deptOf.get(r.employeeId); if (d) e.depts.add(d);
    if (r.why) e.reasons.push(r.why);
    map.set(key, e);
  }

  return [...map.values()].map((e) => {
    // Fuzzy match to a ranked need by shared keyword.
    const words = e.what.toLowerCase().split(/\W+/).filter((w) => w.length > 4);
    const matchNeed = ranked.find((n) => words.some((w) => n.name.toLowerCase().includes(w)));
    const match: ConsolidatedRequest["match"] = matchNeed ? "gap" : e.count >= REQ_THRESHOLD ? "netnew" : "individual";
    return { what: e.what, count: e.count, departments: [...e.depts], reasons: e.reasons.slice(0, 2), match, matchTo: matchNeed?.name ?? null, candidate: e.count >= REQ_THRESHOLD };
  }).sort((a, b) => b.count - a.count);
}
