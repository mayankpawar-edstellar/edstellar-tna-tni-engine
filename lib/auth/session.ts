// Session management via iron-session (sealed, encrypted cookie).
// Multi-tenant: the session carries the organisation (tenantId) whose schema every query in the
// request is routed to (lib/db/prisma.ts), the organisation user, and — for Edstellar staff — the
// staff identity used by the Edstellar portal.
import "server-only";
import { getIronSession, type IronSession } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_META, isRole } from "@/lib/constants";
import { prisma, platformDb, NoTenantError } from "@/lib/db/prisma";
import { ensurePermissionOverrides } from "@/lib/auth/overrides";
import { sessionOptions, type AppSession, type SessionUser, type StaffSession } from "@/lib/auth/session-config";

export type { AppSession, SessionUser, StaffSession } from "@/lib/auth/session-config";
export { sessionOptions } from "@/lib/auth/session-config";

export async function getSession(): Promise<IronSession<AppSession>> {
  const cookieStore = await cookies();
  return getIronSession<AppSession>(cookieStore, sessionOptions);
}

/**
 * Current organisation user or null. The sealed cookie alone is not trusted for lifecycle: every
 * call re-reads the user's status/role, so a Deactivate revokes sign-in on the very next request
 * and a role change applies immediately (BRD §11, v2.1). A suspended organisation signs everyone
 * out. It also keeps the permission-override cache warm so the synchronous `can()` is current.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await getSession();
  const u = session.user;
  if (!u || !session.tenantId) return null;
  try {
    const db = await prisma.user.findUnique({
      where: { id: u.id },
      select: { email: true, name: true, role: true, employeeId: true, status: true, active: true, profileCompletedAt: true, isPlatformStaff: true },
    });
    // Deactivated (or deleted / still-Invited) accounts are treated as signed out.
    if (!db || db.status !== "Active" || !db.active || !isRole(db.role)) return null;
    // A staff workspace session is only valid while the staff login itself is.
    if (db.isPlatformStaff && !session.staff) return null;
    await ensurePermissionOverrides();
    return {
      id: u.id, email: db.email, name: db.name, role: db.role, employeeId: db.employeeId,
      profileComplete: db.isPlatformStaff || !!db.profileCompletedAt,
      isPlatformStaff: db.isPlatformStaff,
    };
  } catch (err) {
    if (err instanceof NoTenantError) return null; // organisation suspended / removed
    throw err;
  }
}

/** Current user (re-validated) or redirect to /login; an unfinished profile goes to /profile. */
export async function requireUser(opts: { allowIncompleteProfile?: boolean } = {}): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.profileComplete && !opts.allowIncompleteProfile) redirect("/profile");
  return user;
}

/** Edstellar staff signed in to the Edstellar portal, or null. */
export async function getCurrentStaff(): Promise<StaffSession | null> {
  const session = await getSession();
  const s = session.staff;
  if (!s) return null;
  const db = await platformDb().platformUser.findUnique({ where: { id: s.id }, select: { email: true, name: true, active: true } });
  if (!db || !db.active) return null;
  return { id: s.id, email: db.email, name: db.name };
}

export async function requireStaff(): Promise<StaffSession> {
  const s = await getCurrentStaff();
  if (!s) redirect("/login");
  return s;
}

/** The portal a user belongs to, from their role. */
export function portalFor(user: SessionUser) {
  return ROLE_META[user.role].portal;
}
