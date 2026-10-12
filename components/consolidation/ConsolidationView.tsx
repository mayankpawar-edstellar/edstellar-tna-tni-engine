import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { computeEmployeeGaps, priorityScore } from "@/lib/analysis/gaps";
import { PageHeader } from "@/components/PageHeader";
import { ConsolidationClient, type ConsolidationData } from "@/components/consolidation/ConsolidationClient";

// Consolidation (BRD §6.7, prototype v2.0): the pivot of the cycle. Every capability signal —
// self, manager, focus groups and employee requests — reconciled into ONE deduplicated,
// source-traced set of needs. Primary unit = the need across the organisation; the per-person
// reconciliation is the drill / audit view. Computed live from the gap engine.
export async function ConsolidationView() {
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Consolidation" subtitle="One deduplicated, source-traced set of needs." /><div className="emptybox">No cycle.</div></>;

  const gaps = await computeEmployeeGaps(org.id);
  if (gaps.length === 0) {
    return <><PageHeader title="Consolidation" subtitle="Every capability signal reconciled into one deduplicated, source-traced set of needs." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No data to consolidate yet</div><div>Consolidation runs once the survey has ratings.</div></div></>;
  }

  // Confirmed themes indexed by canonical item (cohort-level FGD attribution, BRD §6.7).
  const themes = await prisma.theme.findMany({ where: { organisationId: org.id, status: "confirmed" } });
  const themeByItem = new Map<string, { name: string; direction: string | null; rootCause: string }[]>();
  themes.filter((t) => t.linkedItemKey).forEach((t) => { const a = themeByItem.get(t.linkedItemKey!) || []; a.push({ name: t.name, direction: t.surveyRelation, rootCause: t.rootCause }); themeByItem.set(t.linkedItemKey!, a); });

  // Employee development requests — a demand signal folded in at consolidation.
  const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
  const requests = survey ? await prisma.devRequest.findMany({ where: { surveyId: survey.id }, select: { what: true } }) : [];
  const requestsFor = (name: string) => {
    const words = name.toLowerCase().split(/\W+/).filter((w) => w.length > 4);
    return words.length ? requests.filter((r) => words.some((w) => r.what.toLowerCase().includes(w))).length : 0;
  };

  // Per-person needs (gap > 0) with source trace.
  const byEmp = new Map<string, ConsolidationData["employees"][number]>();
  for (const g of gaps) {
    if (g.gap <= 0) continue;
    const e = byEmp.get(g.employeeId) || { id: g.employeeId, name: g.employeeName, dept: g.department, role: g.role, level: g.level, needs: [] };
    const cohortThemes = themeByItem.get(g.itemKey) || [];
    e.needs.push({
      itemType: g.itemType, name: g.name, domain: g.domain, criticality: g.criticality,
      required: g.required, current: g.current, gap: g.gap,
      self: g.self, manager: g.manager, lowConfidence: g.lowConfidence,
      triangulation: cohortThemes.find((t) => t.direction)?.direction ?? null,
      cohortThemes: cohortThemes.map((t) => t.name),
    });
    byEmp.set(g.employeeId, e);
  }
  const employees = [...byEmp.values()].map((e) => ({ ...e, needs: e.needs.sort((a, b) => b.gap - a.gap) })).sort((a, b) => b.needs.length - a.needs.length);

  // Organisation-level reconciliation: collapse every person's needs into distinct needs.
  const agg = new Map<string, ConsolidationData["needs"][number] & { gapSum: number; score: number }>();
  let selfSig = 0, mgrSig = 0;
  for (const g of gaps) {
    if (g.gap <= 0) continue;
    if (g.self != null) selfSig++;
    if (g.managerOriginal != null) mgrSig++;
    const k = `${g.itemType}:${g.itemKey}`;
    const themesHere = themeByItem.get(g.itemKey) || [];
    const a = agg.get(k) || {
      key: k, name: g.name, kind: g.itemType, criticality: g.criticality, people: 0, avgGap: 0, gapSum: 0, score: 0,
      selfN: 0, mgrN: 0, fgd: themesHere.length > 0, requests: requestsFor(g.name),
      triangulation: themesHere.find((t) => t.direction)?.direction ?? null,
      rootCause: themesHere.find((t) => t.direction)?.rootCause ?? null,
      emps: [],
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
    .map((t) => ({ name: t.name, kind: t.linkedItemType === "competency" ? "competency" : "net-new", rootCause: t.rootCause, affected: t.affected }));

  const fgdMatched = needs.filter((n) => n.triangulation).length;
  const data: ConsolidationData = {
    employees, needs, netNew,
    funnel: {
      selfSig, mgrSig, fgdMatched, requests: requests.length,
      perPerson: employees.reduce((a, e) => a + e.needs.length, 0),
    },
  };
  return <ConsolidationClient data={data} />;
}
