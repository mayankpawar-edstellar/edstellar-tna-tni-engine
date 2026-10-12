import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { computeEmployeeGaps, aggregateByItem, roleItemMatrix, perceptionRows, triangulationTags } from "@/lib/analysis/gaps";
import { PROFICIENCY_SCALE } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { GapClient, type GapData } from "@/components/gaps/GapClient";

export async function GapView() {
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Gap Analysis" subtitle="Skill, competency and perception gaps." /><div className="emptybox">No cycle.</div></>;

  const gaps = await computeEmployeeGaps(org.id);
  if (gaps.length === 0) {
    return <><PageHeader title="Gap Analysis" subtitle="Skill, competency and perception gaps across roles and the hierarchy." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No gap data yet</div><div>Gaps are computed once the survey has submitted self and manager ratings.</div></div></>;
  }

  const items = aggregateByItem(gaps);
  const tags = await triangulationTags(org.id);
  const [matrixSkills, matrixComps] = await Promise.all([
    roleItemMatrix(org.id, "skill", gaps),
    roleItemMatrix(org.id, "competency", gaps),
  ]);
  const perception = perceptionRows(gaps);

  // Confirmed FGD theme detail per item (for the drill banner).
  const themes = await prisma.theme.findMany({ where: { organisationId: org.id, status: "confirmed", linkedItemKey: { not: null } } });
  const themeByItem: Record<string, { name: string; direction: string | null; rootCause: string }> = {};
  themes.forEach((t) => { if (t.linkedItemKey && !themeByItem[t.linkedItemKey]) themeByItem[t.linkedItemKey] = { name: t.name, direction: t.surveyRelation, rootCause: t.rootCause }; });
  // Every confirmed, judged theme (incl. net-new Extends with no canonical item) for the triangulation panel.
  const judged = await prisma.theme.findMany({ where: { organisationId: org.id, status: "confirmed", surveyRelation: { not: null } }, orderBy: { createdAt: "asc" } });

  // Employee counts per role (for coverage), and the lookup list.
  const roleCounts = await prisma.employee.groupBy({ by: ["jobRole"], where: { organisationId: org.id, active: true }, _count: true });
  const empByRole = new Map(roleCounts.map((r) => [r.jobRole, r._count]));
  const empList = (await prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { id: true, fullName: true, department: true }, orderBy: { fullName: "asc" } }))
    .map((e) => ({ id: e.id, name: e.fullName, dept: e.department }));

  // Roles requiring each item (from the matrices) → eligible headcount → coverage.
  const rolesRequiring = new Map<string, Set<string>>();
  for (const mx of [matrixSkills, matrixComps]) {
    for (const it of mx.items) for (const role of mx.roles) {
      if (mx.cells[`${role}|${it.key}`]?.required != null) {
        const set = rolesRequiring.get(it.key) || new Set<string>(); set.add(role); rolesRequiring.set(it.key, set);
      }
    }
  }

  // Drill data: employees behind each item's gap (with role + self/manager).
  const drill: Record<string, { employeeId: string; name: string; dept: string; role: string; required: number; self: number | null; manager: number | null; current: number; gap: number }[]> = {};
  const ratedCount: Record<string, number> = {};
  gaps.forEach((g) => {
    const k = `${g.itemType}:${g.itemKey}`;
    ratedCount[k] = (ratedCount[k] || 0) + 1;
    (drill[k] ||= []).push({ employeeId: g.employeeId, name: g.employeeName, dept: g.department, role: g.role, required: g.required, self: g.self, manager: g.manager, current: g.current, gap: g.gap });
  });

  const departments = [...new Set(gaps.map((g) => g.department))].sort();

  // role → departments (to narrow the matrix columns when a department is filtered).
  const roleDeptsMap = new Map<string, Set<string>>();
  gaps.forEach((g) => { const s = roleDeptsMap.get(g.role) || new Set<string>(); s.add(g.department); roleDeptsMap.set(g.role, s); });
  const roleDepts: Record<string, string[]> = Object.fromEntries([...roleDeptsMap].map(([r, s]) => [r, [...s]]));

  // Perception distribution (aligned / over / under), on integer levels.
  const paired = gaps.filter((g) => g.perception != null);
  const over = paired.filter((g) => (g.perception ?? 0) > 0).length;
  const under = paired.filter((g) => (g.perception ?? 0) < 0).length;
  const aligned = paired.length - over - under;
  const pct = (n: number) => (paired.length ? Math.round((n / paired.length) * 100) : 0);

  const data: GapData = {
    departments,
    scale: PROFICIENCY_SCALE,
    employees: empList,
    items: items.map((i) => {
      const key = `${i.itemType}:${i.itemKey}`;
      const eligible = [...(rolesRequiring.get(i.itemKey) || [])].reduce((s, r) => s + (empByRole.get(r) || 0), 0);
      const rated = ratedCount[key] || 0;
      return { ...i, triangulation: tags.get(i.itemKey) ?? null, theme: themeByItem[i.itemKey] ?? null, coverage: eligible ? Math.round((rated / eligible) * 100) : 0, rated };
    }),
    matrixSkills, matrixComps, perception, drill, roleDepts,
    itemDepts: Object.fromEntries(items.map((i) => [`${i.itemType}:${i.itemKey}`, i.departments])),
    perceptionDist: { aligned: pct(aligned), over: pct(over), under: pct(under) },
    themes: judged.map((t) => ({ name: t.name, item: t.linkedItemType === "net-new" || !t.linkedItemKey ? null : t.linkedItemName, direction: t.surveyRelation!, rootCause: t.rootCause })),
  };
  return <GapClient data={data} />;
}
