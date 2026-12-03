import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma, platformDb, withTenant, tenantInfo } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { startTenantSession } from "@/lib/auth/start-session";
import { findTenantsForEmail } from "@/lib/platform/directory";
import { isRole, ROLE_META, type Role } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { allow, clientIp } from "@/lib/ratelimit";
import { getT } from "@/lib/i18n/server";
import type { TFn } from "@/lib/i18n/config";

// One sign-in for everyone: Edstellar staff land on the Edstellar portal; organisation users are
// routed to their organisation (UserDirectory) and land in their portal (or the profile form).
const schema = z.object({ email: z.string().email(), password: z.string().min(1) });
const DUMMY = "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidin";
const FAIL = (t: TFn) => NextResponse.json({ error: t("Incorrect email or password.") }, { status: 401 });

export async function POST(req: Request) {
  const t = await getT();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t("Invalid email or password format.") }, { status: 400 });
  const email = parsed.data.email.trim().toLowerCase();
  const { password } = parsed.data;
  if (!allow(`login:${await clientIp()}`, 20, 10 * 60_000) || !allow(`login:${email}`, 10, 10 * 60_000)) {
    return NextResponse.json({ error: t("Too many sign-in attempts. Wait a few minutes and try again.") }, { status: 429 });
  }

  // 1) Edstellar staff
  const staff = await platformDb().platformUser.findUnique({ where: { email } });
  if (staff) {
    const ok = await bcrypt.compare(password, staff.passwordHash ?? DUMMY);
    if (!ok || !staff.active) return FAIL(t);
    const session = await getSession();
    session.staff = { id: staff.id, email: staff.email, name: staff.name };
    delete session.user;
    delete session.tenantId;
    await session.save();
    await platformDb().platformUser.update({ where: { id: staff.id }, data: { lastLoginAt: new Date() } });
    return NextResponse.json({ ok: true, redirect: "/edstellar" });
  }

  // 2) Organisation users
  const tenants = await findTenantsForEmail(email);
  for (const tenantId of tenants) {
    const tenant = await tenantInfo(tenantId);
    if (!tenant) continue;
    const result = await withTenant(tenantId, async () => {
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user || user.isPlatformStaff) return null;
      const ok = await bcrypt.compare(password, user.passwordHash ?? DUMMY);
      // Only Active accounts may sign in: Invited users activate via their sign-in link first and
      // Deactivated users are refused (records and audit history are kept) — BRD §11, v2.1.
      if (!ok || !user.active || user.status !== "Active" || !isRole(user.role)) return null;
      if (tenant.status !== "active") return { suspended: true as const };
      const redirect = await startTenantSession(tenantId, user);
      await logActivity({
        actor: { id: user.id, email: user.email, name: user.name, role: user.role as Role, employeeId: user.employeeId },
        category: "Access", action: `Signed in (${ROLE_META[user.role as Role].label})`, entityType: "User", entityId: user.id,
      });
      return { redirect };
    });
    if (result && "suspended" in result) {
      return NextResponse.json({ error: t("Your organisation's access is currently suspended. Contact Edstellar.") }, { status: 403 });
    }
    if (result) return NextResponse.json({ ok: true, redirect: result.redirect });
  }
  await bcrypt.compare(password, DUMMY); // keep timing similar for unknown emails
  return FAIL(t);
}
