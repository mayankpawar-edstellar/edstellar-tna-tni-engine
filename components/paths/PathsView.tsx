import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { isConfigured } from "@/lib/ai/provider";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { PageHeader } from "@/components/PageHeader";
import { PathsClient, type PathsData } from "@/components/paths/PathsClient";

export async function PathsView({ fixedEmployeeId, scopeIds }: { fixedEmployeeId?: string; scopeIds?: string[] }) {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Learning Paths" subtitle="AI-personalised, sequenced paths." /><div className="emptybox">No cycle.</div></>;

  let gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.gap > 0);
  if (fixedEmployeeId) gaps = gaps.filter((g) => g.employeeId === fixedEmployeeId);
  else if (scopeIds) gaps = gaps.filter((g) => scopeIds.includes(g.employeeId));
  const withGaps = [...new Map(gaps.map((g) => [g.employeeId, { id: g.employeeId, name: g.employeeName, role: g.role, dept: g.department }])).values()];

  if (withGaps.length === 0) {
    return <><PageHeader title="Learning Paths" subtitle="AI-personalised, sequenced learning paths per employee, paced against available training capacity." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No paths yet</div><div>Learning paths are sequenced from each person&apos;s gaps once the survey has ratings.</div></div></>;
  }

  const selectedId = fixedEmployeeId ?? withGaps[0].id;
  const path = await prisma.learningPath.findUnique({
    where: { organisationId_employeeId: { organisationId: org.id, employeeId: selectedId } },
    include: { steps: { orderBy: { order: "asc" } } },
  });

  const data: PathsData = {
    fixed: !!fixedEmployeeId,
    employees: withGaps,
    selectedId,
    aiConfigured: isConfigured(),
    canEdit: can(user.role, "paths.edit", "E"),
    canGenerate: can(user.role, "paths.edit", "V"),
    steps: (path?.steps ?? []).map((s) => ({ id: s.id, order: s.order, title: s.title, itemName: s.itemName, currentLevel: s.currentLevel, targetLevel: s.targetLevel, intervention: s.intervention, quarter: s.quarter, prerequisite: s.prerequisite, status: s.status, isModified: s.isModified })),
  };
  return <PathsClient data={data} />;
}
