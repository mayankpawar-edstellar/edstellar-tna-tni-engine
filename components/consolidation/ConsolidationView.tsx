import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { employeeScopeWhere } from "@/lib/auth/scope";
import { computeEmployeeGaps, getGapAnchor, priorityScore } from "@/lib/analysis/gaps";
import { cohortLoader } from "@/lib/fgd/cohort";
import { parseList, themeConcerns } from "@/lib/fgd/rules";
import { PageHeader } from "@/components/PageHeader";
import { ConsolidationClient, type ConsolidationData, type PersonNeed } from "@/components/consolidation/ConsolidationClient";
import { getT } from "@/lib/i18n/server";

// Consolidation (BRD v2.1 §6.7): every capability signal — self, manager, focus groups (and employee
// requests at organisation level) — reconciled into ONE deduplicated, source-traced set of needs.
// Primary view = one employee at a time; the organisation "by need" roll-up is secondary. Focus-group
// attribution is cohort-level (decision 2): a confirmed theme on the item counts for a person only when
// it concerns their department, role or level — never "any theme", never implying attendance.
const VERDICT_RANK: Record<string, number> = { Contradicts: 3, Corroborates: 2, Extends: 1 };

export async function ConsolidationView() {
  const t = await getT();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title={t("Consolidation")} subtitle={t("One deduplicated, source-traced set of needs.")} /><div className="emptybox">{t("No cycle.")}</div></>;
  const user = await requireUser();

  const [anchor, allGaps, scope] = await Promise.all([getGapAnchor(org.id), computeEmployeeGaps(org.id), employeeScopeWhere(user)]);
  const inScope = await prisma.employee.findMany({
    where: { AND: [{ organisationId: org.id, excludedFromAssessment: false }, scope] },
    select: { id: true, fullName: true, department: true, jobRole: true, jobLevel: true, manager: { select: { fullName: true } } },
    orderBy: { fullName: "asc" },
  });
  const scopeIds = new Set(inScope.map((e) => e.id));
  const gaps = allGaps.filter((g) => scopeIds.has(g.employeeId));
  if (inScope.length === 0 || allGaps.length === 0) {
    return <><PageHeader title={t("Consolidation")} subtitle={t("Every capability signal reconciled into one deduplicated, source-traced set of needs.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No data to consolidate yet")}</div><div>{t("Consolidation runs once the survey has ratings.")}</div></div></>;
  }

  // Confirmed themes by canonical item, with their structured cohort (fallback: departments of the
  // groups that raised the theme).
  const themes = await prisma.theme.findMany({ where: { organisationId: org.id, status: "confirmed" } });
  const cohortOf = await cohortLoader(org.id);
  const themeByItem = new Map<string, { name: string; verdict: string | null; rootCause: string; departments: string[]; roles: string[]; levels: string[]; fallback: string[] }[]>();
  for (const t of themes) {
    if (!t.linkedItemKey) continue;
    const a = themeByItem.get(t.linkedItemKey) || [];
    a.push({
      name: t.name, verdict: t.surveyRelation, rootCause: t.rootCause,
      departments: parseList(t.affectedDepartmentsJson), roles: parseList(t.affectedRolesJson), levels: parseList(t.affectedLevelsJson),
      fallback: cohortOf(t).departments,
    });
    themeByItem.set(t.linkedItemKey, a);
  }

  // ---------------------------------------------------------------- per person (primary)
  const needsByEmp = new Map<string, PersonNeed[]>();
  for (const g of gaps) {
    if (g.gap <= 0) continue;
    const concerning = (themeByItem.get(g.itemKey) || []).filter((t) => themeConcerns(t, { department: g.department, role: g.role, level: g.level }, t.fallback));
    const lead = [...concerning].filter((t) => t.verdict).sort((a, b) => (VERDICT_RANK[b.verdict!] ?? 0) - (VERDICT_RANK[a.verdict!] ?? 0))[0];
    const list = needsByEmp.get(g.employeeId) || [];
    list.push({
      kind: g.itemType, name: g.name, domain: g.domain, criticality: g.criticality,
      current: g.current, required: g.required, gap: g.gap, score: priorityScore(g.gap, g.criticality),
      self: g.self != null, manager: g.managerOriginal != null, lowConfidence: g.lowConfidence, calibrated: g.calibrated,
      focusGroup: concerning.length > 0, themes: concerning.map((t) => t.name),
      verdict: lead?.verdict ?? null, rootCause: lead?.rootCause ?? null,
    });
    needsByEmp.set(g.employeeId, list);
  }
  const employees: ConsolidationData["employees"] = inScope.map((e) => ({
    id: e.id, name: e.fullName, dept: e.department ?? "—", role: e.jobRole ?? "—", level: e.jobLevel ?? "—", manager: e.manager?.fullName ?? null,
    needs: (needsByEmp.get(e.id) || []).sort((a, b) => b.score - a.score || b.gap - a.gap),
  }));

  // ---------------------------------------------------------------- organisation by need (secondary)
  const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
  const requests = survey ? await prisma.devRequest.findMany({ where: { surveyId: survey.id }, select: { what: true } }) : [];
  const requestsFor = (name: string) => {
    const words = name.toLowerCase().split(/\W+/).filter((w) => w.length > 4);
    return words.length ? requests.filter((r) => words.some((w) => r.what.toLowerCase().includes(w))).length : 0;
  };
  const agg = new Map<string, ConsolidationData["needs"][number] & { gapSum: number }>();
  let selfSig = 0, mgrSig = 0;
  for (const g of gaps) {
    if (g.gap <= 0) continue;
    if (g.self != null) selfSig++;
    if (g.managerOriginal != null) mgrSig++;
    const k = `${g.itemType}:${g.itemKey}`;
    const themesHere = themeByItem.get(g.itemKey) || [];
    const lead = themesHere.find((t) => t.verdict);
    const a = agg.get(k) || {
      key: k, name: g.name, kind: g.itemType, criticality: g.criticality, people: 0, avgGap: 0, gapSum: 0,
      selfN: 0, mgrN: 0, fgd: themesHere.length > 0, requests: requestsFor(g.name),
      triangulation: lead?.verdict ?? null, rootCause: lead?.rootCause ?? null, emps: [],
    };
    a.people++; a.gapSum += g.gap;
    if (g.self != null) a.selfN++;
    if (g.managerOriginal != null) a.mgrN++;
    a.emps.push({ id: g.employeeId, name: g.employeeName, dept: g.department, gap: g.gap });
    agg.set(k, a);
  }
  const needs = [...agg.values()].map((a) => {
    const avgGap = Math.round((a.gapSum / a.people) * 10) / 10;
    return { ...a, avgGap, score: priorityScore(avgGap, a.criticality, a.people), emps: a.emps.sort((x, y) => y.gap - x.gap) };
  }).sort((x, y) => y.score - x.score)
    .map((a) => ({ key: a.key, name: a.name, kind: a.kind, criticality: a.criticality, people: a.people, avgGap: a.avgGap, selfN: a.selfN, mgrN: a.mgrN, fgd: a.fgd, requests: a.requests, triangulation: a.triangulation, rootCause: a.rootCause, emps: a.emps }));

  // Net-new needs surfaced only in focus groups (Extends with no canonical item in the survey).
  const netNew = themes.filter((t) => t.surveyRelation === "Extends" && (!t.linkedItemKey || !agg.has(`${t.linkedItemType}:${t.linkedItemKey}`)))
    .map((t) => ({ name: t.name, kind: t.linkedItemType === "competency" ? "competency" : "net-new", rootCause: t.rootCause, affected: parseList(t.affectedDepartmentsJson).join(", ") || t.affected }));

  const data: ConsolidationData = {
    anchor, employees, needs, netNew,
    funnel: {
      selfSig, mgrSig, fgdMatched: needs.filter((n) => n.triangulation).length, requests: requests.length,
      perPerson: employees.reduce((a, e) => a + e.needs.length, 0),
    },
  };
  return <ConsolidationClient data={data} />;
}
