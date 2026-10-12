import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser, portalFor } from "@/lib/auth/session";
import { computeEmployeeGaps, priorityScore } from "@/lib/analysis/gaps";
import { getProgrammes } from "@/lib/analysis/tni";
import { PageHeader } from "@/components/PageHeader";
import { IdpClient, type IdpData } from "@/components/idp/IdpClient";

function interventionFor(itemType: string, gap: number): string {
  if (itemType === "competency") return "Coaching + on-the-job";
  if (gap >= 2) return "Formal training";
  if (gap >= 1) return "On-the-job";
  return "Mentoring";
}

const CAP = 6; // top priorities per person (prototype v2.0); the rest are deferred
const quarterFor = (i: number) => `Q${Math.min(4, Math.floor(i / 2) + 1)}`;

/**
 * Development plans (BRD §6.10, prototype v2.0). One source of truth, three altitudes.
 * - fixedEmployeeId: employee portal — their own plan only, no other levels.
 * - scopeIds: manager / department-head portals — individual plans for their scope only.
 */
export async function IdpView({ fixedEmployeeId, scopeIds, title }: { fixedEmployeeId?: string; scopeIds?: string[]; title?: string } = {}) {
  const user = await requireUser();
  const org = await getActiveOrg();
  const heading = title ?? "Development Plans";
  if (!org) return <><PageHeader title={heading} subtitle="IDPs at three levels." /><div className="emptybox">No cycle.</div></>;

  let gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.gap > 0);
  if (fixedEmployeeId) gaps = gaps.filter((g) => g.employeeId === fixedEmployeeId);
  else if (scopeIds) gaps = gaps.filter((g) => scopeIds.includes(g.employeeId));
  if (gaps.length === 0) {
    return <><PageHeader title={heading} subtitle="Individual plans roll up to department, then to the organisation." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No plans yet</div><div>Plans generate from the gap analysis once the survey has ratings.</div></div></>;
  }

  const empIds = [...new Set(gaps.map((g) => g.employeeId))];
  const [emps, paths, programmes] = await Promise.all([
    prisma.employee.findMany({ where: { id: { in: empIds } }, select: { id: true, jobLevel: true, manager: { select: { fullName: true } } } }),
    prisma.learningPath.findMany({ where: { organisationId: org.id, employeeId: { in: empIds } }, include: { steps: { orderBy: { order: "asc" } } } }),
    fixedEmployeeId || scopeIds ? Promise.resolve([]) : getProgrammes(org.id),
  ]);
  const empMeta = new Map(emps.map((e) => [e.id, e]));
  const pathBy = new Map(paths.map((p) => [p.employeeId, p.steps]));

  // Individual level: needs per employee, ranked by individual priority (gap × criticality).
  const grouped = new Map<string, typeof gaps>();
  gaps.forEach((g) => grouped.set(g.employeeId, [...(grouped.get(g.employeeId) || []), g]));
  const individuals: IdpData["individuals"] = [...grouped.entries()].map(([id, gs]) => {
    const first = gs[0];
    const ranked = gs
      .map((g) => ({ name: g.name, kind: g.itemType, current: g.current, required: g.required, gap: +g.gap.toFixed(1), criticality: g.criticality, intervention: interventionFor(g.itemType, g.gap), priority: priorityScore(g.gap, g.criticality) }))
      .sort((a, b) => b.priority - a.priority);
    const needs = ranked.map((n, i) => ({ ...n, quarter: i < CAP ? quarterFor(i) : null }));
    const saved = pathBy.get(id);
    const path = saved && saved.length
      ? saved.map((s) => ({ name: s.itemName, kind: (needs.find((n) => n.name === s.itemName)?.kind ?? "skill") as "skill" | "competency", current: s.currentLevel, required: s.targetLevel, mode: s.intervention, quarter: s.quarter ?? "", prerequisite: s.prerequisite }))
      : needs.slice(0, CAP).map((n, i) => ({ name: n.name, kind: n.kind, current: n.current, required: n.required, mode: n.intervention, quarter: n.quarter ?? "", prerequisite: i > 0 && needs[i - 1].kind === n.kind && n.kind === "competency" }));
    const m = empMeta.get(id);
    return { id, name: first.employeeName, role: first.role, dept: first.department, level: m?.jobLevel ?? first.level, manager: m?.manager?.fullName ?? null, needs, path, pathSaved: !!(saved && saved.length) };
  }).sort((a, b) => a.name.localeCompare(b.name));

  // Department level: distinct needs + headcount per department.
  const deptMap = new Map<string, Map<string, number>>();
  gaps.forEach((g) => { const d = deptMap.get(g.department) || new Map(); d.set(g.name, (d.get(g.name) || 0) + 1); deptMap.set(g.department, d); });
  const departments = [...deptMap.entries()].map(([dept, needs]) => ({
    dept, headcount: individuals.filter((i) => i.dept === dept).length,
    needs: [...needs.entries()].map(([name, n]) => ({ name, headcount: n })).sort((a, b) => b.headcount - a.headcount),
  }));

  const portal = portalFor(user);
  const data: IdpData = {
    orgName: org.name,
    portal,
    fixedEmployeeId: fixedEmployeeId ?? null,
    levels: fixedEmployeeId || scopeIds ? ["Individual"] : ["Individual", "Department", "Organisation"],
    title: heading,
    individuals,
    departments,
    organisation: { total: individuals.length, programmes: programmes.map((p) => ({ name: p.name, headcount: p.headcount, criticality: p.criticality })) },
  };
  return <IdpClient data={data} />;
}
