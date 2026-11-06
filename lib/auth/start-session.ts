// Shared sign-in completion: set the session for an organisation user and pick the landing page.
import "server-only";
import { getSession } from "@/lib/auth/session";
import { homeForRole, isRole, type Role } from "@/lib/constants";
import { prisma } from "@/lib/db/prisma";

export interface TenantUserRow {
  id: string; email: string; name: string; role: string; employeeId: string | null;
  profileCompletedAt: Date | null; isPlatformStaff: boolean;
}

/** Must run inside the user's tenant scope. Returns where to send the browser. */
export async function startTenantSession(tenantId: string, u: TenantUserRow, keepStaff = false): Promise<string> {
  if (!isRole(u.role)) throw new Error("Invalid role");
  const session = await getSession();
  if (!keepStaff) delete session.staff;
  session.tenantId = tenantId;
  session.user = { id: u.id, email: u.email, name: u.name, role: u.role as Role, employeeId: u.employeeId };
  await session.save();
  await prisma.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
  if (!u.isPlatformStaff && !u.profileCompletedAt) return "/profile";
  return "/" + homeForRole(u.role as Role);
}
