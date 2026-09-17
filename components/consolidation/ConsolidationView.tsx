import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { PageHeader } from "@/components/PageHeader";
import { ConsolidationClient, type ConsolidationData } from "@/components/consolidation/ConsolidationClient";

export async function ConsolidationView() {
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Consolidation" subtitle="One reconciled need set per person." /><div className="emptybox">No cycle.</div></>;

  const gaps = await computeEmployeeGaps(org.id);
  if (gaps.length === 0) {
    return <><PageHeader title="Consolidation & Triangulation" subtitle="Reconcile survey and focus-group outputs into one need set per person, with source trace." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No data to consolidate yet</div><div>Consolidation runs once the survey has ratings.</div></div></>;
  }

  // Confirmed themes indexed by canonical item (cohort-level FGD attribution, BRD §6.7).
  const themes = await prisma.theme.findMany({ where: { organisationId: org.id, status: "confirmed", linkedItemKey: { not: null } } });
  const themeByItem = new Map<string, { name: string; direction: string | null; rootCause: string }[]>();
  themes.forEach((t) => { const a = themeByItem.get(t.linkedItemKey!) || []; a.push({ name: t.name, direction: t.surveyRelation, rootCause: t.rootCause }); themeByItem.set(t.linkedItemKey!, a); });

  // Group needs (gap > 0) per employee, with source trace.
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

  const data: ConsolidationData = { employees, totalNeeds: employees.reduce((a, e) => a + e.needs.length, 0), themedItems: themeByItem.size };
  return <ConsolidationClient data={data} />;
}
