import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can, ACTIONS, ACTION_LABELS, permissionCode, type Action } from "@/lib/auth/rbac";
import { ROLE_LIST, ROLE_META } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { AccessClient, type AccessData } from "@/components/access/AccessClient";

export async function AccessView() {
  const user = await requireUser();
  const org = await getActiveOrg();

  const [users, employees] = await Promise.all([
    prisma.user.findMany({ orderBy: { createdAt: "asc" }, include: { employee: true } }),
    org ? prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { id: true, fullName: true, department: true }, orderBy: { fullName: "asc" } }) : Promise.resolve([]),
  ]);

  const data: AccessData = {
    canManage: can(user.role, "users.manage", "F"),
    roles: ROLE_LIST.map((r) => ({ id: r, label: ROLE_META[r].label, scope: ROLE_META[r].scope, portal: ROLE_META[r].portal })),
    matrix: (ACTIONS as readonly Action[]).map((a) => ({ action: a, label: ACTION_LABELS[a], codes: ROLE_LIST.map((r) => permissionCode(r, a)) })),
    users: users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active, employeeId: u.employeeId, employeeName: u.employee?.fullName ?? null, lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null })),
    employees: employees.map((e) => ({ id: e.id, name: `${e.fullName} · ${e.department}` })),
  };
  return (
    <>
      <PageHeader title="Users & Access" subtitle="Role-based access with row-level data scope: managers see their team, department heads their department. Enforced at the data layer (BRD §11)." />
      <AccessClient data={data} />
    </>
  );
}
