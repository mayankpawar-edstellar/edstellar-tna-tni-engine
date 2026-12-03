// Row-level data scope — BRD §11.2. RBAC (rbac.ts) decides which ACTIONS a role may perform;
// this decides which RECORDS those actions may touch. Both are enforced at the data layer:
// callers build queries with `employeeScopeWhere()` so a role never receives out-of-scope rows
// even through the API.
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { ROLE_META } from "@/lib/constants";
import type { SessionUser } from "@/lib/auth/session";
import { can, type Action, type PermLevel } from "@/lib/auth/rbac";
import { tx } from "@/lib/i18n/config";

// A where-fragment that matches nothing (safe default-deny).
const MATCH_NONE: Prisma.EmployeeWhereInput = { id: "__no_access__" };

/** Resolve the user's own Employee context (id, department, org) used to build scope. */
export async function resolveEmployeeContext(
  user: SessionUser
): Promise<{ employeeId?: string; department?: string; organisationId?: string }> {
  if (!user.employeeId) return {};
  const emp = await prisma.employee.findUnique({
    where: { id: user.employeeId },
    select: { id: true, department: true, organisationId: true },
  });
  return emp
    ? { employeeId: emp.id, department: emp.department ?? undefined, organisationId: emp.organisationId }
    : {};
}

/** Prisma `where` fragment restricting Employee queries to the user's scope. */
export async function employeeScopeWhere(user: SessionUser): Promise<Prisma.EmployeeWhereInput> {
  const scope = ROLE_META[user.role].scope;
  switch (scope) {
    case "org":
      return {}; // organisation-wide (single-tenant build)
    case "department": {
      const ctx = await resolveEmployeeContext(user);
      return ctx.department ? { department: ctx.department } : MATCH_NONE;
    }
    case "team": {
      const ctx = await resolveEmployeeContext(user);
      return ctx.employeeId ? { managerId: ctx.employeeId } : MATCH_NONE;
    }
    case "own":
      return user.employeeId ? { id: user.employeeId } : MATCH_NONE;
    case "sessions":
      return MATCH_NONE; // facilitator: no access to individual employee/survey records (§11.2)
    default:
      return MATCH_NONE;
  }
}

/** Whether the user may access a specific employee record (post-fetch guard for detail views). */
export async function canAccessEmployee(user: SessionUser, employeeId: string): Promise<boolean> {
  const where = await employeeScopeWhere(user);
  const hit = await prisma.employee.findFirst({
    where: { AND: [{ id: employeeId }, where] },
    select: { id: true },
  });
  return !!hit;
}

// --- API guard helpers -------------------------------------------------------

/** Thrown by assertCan; API routes translate this to a 403. */
export class ForbiddenError extends Error {
  status = 403;
  constructor(message: string = tx("Forbidden")) {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** Throw 403 unless the user has at least `need` on `action` (RBAC check). */
export function assertCan(user: SessionUser, action: Action, need: Exclude<PermLevel, null> = "V") {
  if (!can(user.role, action, need)) {
    throw new ForbiddenError(`Role ${user.role} lacks ${need} on ${action}`);
  }
}
