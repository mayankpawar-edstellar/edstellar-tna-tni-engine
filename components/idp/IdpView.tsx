import { getActiveOrg } from "@/lib/org";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { getProgrammes } from "@/lib/analysis/tni";
import { PageHeader } from "@/components/PageHeader";
import { IdpClient, type IdpData } from "@/components/idp/IdpClient";

function interventionFor(itemType: string, gap: number): string {
  if (itemType === "competency") return "Coaching + on-the-job";
  if (gap >= 2) return "Formal training";
  if (gap >= 1) return "On-the-job";
  return "Mentoring";
}

export async function IdpView() {
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Development Plans" subtitle="IDPs at three levels." /><div className="emptybox">No cycle.</div></>;

  const gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.gap > 0);
  if (gaps.length === 0) {
    return <><PageHeader title="Development Plans" subtitle="Individual development plans, rolled up cleanly to department and organisation level." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No plans yet</div><div>IDPs generate from the gap analysis once the survey has ratings.</div></div></>;
  }

  const programmes = await getProgrammes(org.id);

  // Individual level: needs per employee.
  const empMap = new Map<string, IdpData["individuals"][number]>();
  gaps.forEach((g) => {
    const e = empMap.get(g.employeeId) || { id: g.employeeId, name: g.employeeName, role: g.role, dept: g.department, needs: [] };
    e.needs.push({ name: g.name, current: g.current, required: g.required, intervention: interventionFor(g.itemType, g.gap) });
    empMap.set(g.employeeId, e);
  });
  const individuals = [...empMap.values()].map((e) => ({ ...e, needs: e.needs.sort((a, b) => b.required - b.current - (a.required - a.current)) }));

  // Department level: distinct needs + headcount per department.
  const deptMap = new Map<string, Map<string, number>>();
  gaps.forEach((g) => { const d = deptMap.get(g.department) || new Map(); d.set(g.name, (d.get(g.name) || 0) + 1); deptMap.set(g.department, d); });
  const departments = [...deptMap.entries()].map(([dept, needs]) => ({
    dept, headcount: individuals.filter((i) => i.dept === dept).length,
    needs: [...needs.entries()].map(([name, n]) => ({ name, headcount: n })).sort((a, b) => b.headcount - a.headcount),
  }));

  const data: IdpData = {
    orgName: org.name,
    individuals,
    departments,
    organisation: { total: individuals.length, programmes: programmes.map((p) => ({ name: p.name, headcount: p.headcount, criticality: p.criticality })) },
  };
  return <IdpClient data={data} />;
}
