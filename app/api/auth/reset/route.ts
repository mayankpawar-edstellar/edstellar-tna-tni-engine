import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma, platformDb, withTenant, tenantInfo } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { startTenantSession } from "@/lib/auth/start-session";
import { logActivity } from "@/lib/activity";
import type { Role } from "@/lib/constants";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Password reset (and the Edstellar staff set-password link, t=platform).
const schema = z.object({ t: z.string().min(1), token: z.string().min(10), password: z.string().min(8, tx("Use at least 8 characters.")) });
const INVALID = tx("This link is invalid or has expired. Request a new one from the sign-in page.");

export async function POST(req: Request) {
  const t = await getT();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t(parsed.error.issues[0]?.message ?? "Invalid request.") }, { status: 400 });
  const { t: tenantKey, token, password } = parsed.data;
  const passwordHash = await bcrypt.hash(password, 10);

  if (tenantKey === "platform") {
    const s = await platformDb().platformUser.findUnique({ where: { resetToken: token } });
    if (!s || !s.active || !s.resetExpires || s.resetExpires < new Date()) return NextResponse.json({ error: t(INVALID) }, { status: 400 });
    await platformDb().platformUser.update({ where: { id: s.id }, data: { passwordHash, resetToken: null, resetExpires: null, lastLoginAt: new Date() } });
    const session = await getSession();
    session.staff = { id: s.id, email: s.email, name: s.name };
    delete session.user; delete session.tenantId;
    await session.save();
    return NextResponse.json({ ok: true, redirect: "/edstellar" });
  }

  const tenant = await tenantInfo(tenantKey);
  if (!tenant) return NextResponse.json({ error: t(INVALID) }, { status: 400 });
  if (tenant.status !== "active") return NextResponse.json({ error: t("Your organisation's access is currently suspended. Contact Edstellar.") }, { status: 403 });
  return withTenant(tenantKey, async () => {
    const u = await prisma.user.findUnique({ where: { resetToken: token } });
    if (!u || u.status !== "Active" || !u.active || !u.resetExpires || u.resetExpires < new Date()) return NextResponse.json({ error: t(INVALID) }, { status: 400 });
    const nu = await prisma.user.update({ where: { id: u.id }, data: { passwordHash, resetToken: null, resetExpires: null } });
    const redirect = await startTenantSession(tenantKey, nu);
    await logActivity({ actor: { id: nu.id, email: nu.email, name: nu.name, role: nu.role as Role, employeeId: nu.employeeId }, category: "Access", action: "Reset password via emailed link", entityType: "User", entityId: nu.id });
    return NextResponse.json({ ok: true, redirect });
  });
}
