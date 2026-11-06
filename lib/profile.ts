// First-sign-in profile (multi-tenant onboarding): every organisation user — Super Admin, Admin
// and employee alike — fills the organisation's employee-master field set before anything else
// opens. Values land on their Employee record (created when they are not on the master yet).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { loadImportContext, type ImportContext } from "@/lib/sanitise/context";
import type { SessionUser } from "@/lib/auth/session";

export const NO_MANAGER = "__none__";

export interface ProfileData {
  ctx: ImportContext | null;
  orgName: string;
  employee: {
    id: string; employeeCode: string; fullName: string; department: string | null; businessUnit: string | null; jobRole: string | null;
    jobLevel: string | null; managerId: string | null; secondaryManagerId: string | null; consent: boolean; location: string | null;
    team: string | null; employmentType: string | null; availableTrainingDays: number | null; extendedJson: string | null;
  } | null;
  roles: string[];
  people: { id: string; name: string; code: string; dept: string | null }[];
}

/** The user's Employee record: the linked one, else an unlinked one with the same work email. */
export async function findOwnEmployee(user: SessionUser, organisationId: string) {
  const select = {
    id: true, employeeCode: true, fullName: true, department: true, businessUnit: true, jobRole: true, jobLevel: true,
    managerId: true, secondaryManagerId: true, consent: true, location: true, team: true, employmentType: true,
    availableTrainingDays: true, extendedJson: true,
  } as const;
  if (user.employeeId) {
    const e = await prisma.employee.findUnique({ where: { id: user.employeeId }, select });
    if (e) return e;
  }
  return prisma.employee.findFirst({ where: { organisationId, workEmail: { equals: user.email, mode: "insensitive" }, user: { is: null } }, select });
}

export async function loadProfileData(user: SessionUser): Promise<ProfileData> {
  const org = await getActiveOrg();
  if (!org) return { ctx: null, orgName: "", employee: null, roles: [], people: [] };
  const ctx = await loadImportContext(org);
  const employee = await findOwnEmployee(user, org.id);
  const [roleRows, jobRoles, people] = await Promise.all([
    prisma.role.findMany({ where: { organisationId: org.id }, select: { title: true } }),
    prisma.employee.findMany({ where: { organisationId: org.id, active: true, jobRole: { not: null } }, select: { jobRole: true }, distinct: ["jobRole"] }),
    prisma.employee.findMany({ where: { organisationId: org.id, active: true, ...(employee ? { id: { not: employee.id } } : {}) }, select: { id: true, fullName: true, employeeCode: true, department: true }, orderBy: { fullName: "asc" } }),
  ]);
  const roles = [...new Set([...roleRows.map((r) => r.title), ...jobRoles.map((r) => r.jobRole!)])].sort((a, b) => a.localeCompare(b));
  return {
    ctx, orgName: org.name, employee, roles,
    people: people.map((p) => ({ id: p.id, name: p.fullName, code: p.employeeCode, dept: p.department })),
  };
}
