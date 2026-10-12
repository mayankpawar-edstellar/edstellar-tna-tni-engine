import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { modeConfigured } from "@/lib/ai/provider";
import { stepControl } from "@/lib/ai/governance";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { PageHeader } from "@/components/PageHeader";
import { PathsClient, type PathsData } from "@/components/paths/PathsClient";

export async function PathsView({ fixedEmployeeId, scopeIds, initialEmployeeId }: { fixedEmployeeId?: string; scopeIds?: string[]; initialEmployeeId?: string }) {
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

  // ?emp= deep link (e.g. from a development plan) preselects that person when they are in scope.
  const selectedId = fixedEmployeeId ?? (withGaps.some((e) => e.id === initialEmployeeId) ? initialEmployeeId! : withGaps[0].id);
  const path = await prisma.learningPath.findUnique({
    where: { organisationId_employeeId: { organisationId: org.id, employeeId: selectedId } },
    include: { steps: { orderBy: { order: "asc" } } },
  });

  const gov = await stepControl("Learning-path generation"); // BRD §10.4 per-step control
  const data: PathsData = {
    fixed: !!fixedEmployeeId,
    employees: withGaps,
    selectedId,
    aiConfigured: modeConfigured(gov.mode),
    aiMode: gov.mode,
    aiControl: gov.control,
    canEdit: can(user.role, "paths.edit", "E"),
    canGenerate: can(user.role, "paths.edit", "V"),
    steps: (path?.steps ?? []).map((s) => ({ id: s.id, order: s.order, title: s.title, itemName: s.itemName, currentLevel: s.currentLevel, targetLevel: s.targetLevel, intervention: s.intervention, quarter: s.quarter, prerequisite: s.prerequisite, status: s.status, isModified: s.isModified })),
  };
  return <PathsClient data={data} />;
}
