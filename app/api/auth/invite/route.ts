import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma, withTenant, tenantInfo } from "@/lib/db/prisma";
import { isRole, ROLE_META, type Role } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { startTenantSession } from "@/lib/auth/start-session";
import { registerEmail } from "@/lib/platform/directory";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Sign-in link acceptance (BRD §11, v2.1): the invitee sets a password, the account moves
// Invited → Active, the one-time token is cleared and they are signed in (→ profile form).
const schema = z.object({ t: z.string().min(1), token: z.string().min(10), password: z.string().min(8, tx("Use at least 8 characters.")) });
const INVALID = tx("This sign-in link is invalid or has expired. Ask your administrator for a new one.");

export async function POST(req: Request) {
  const t = await getT();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: t(parsed.error.issues[0]?.message ?? "Invalid request.") }, { status: 400 });
  const { t: tenantKey, token, password } = parsed.data;
  const tenant = await tenantInfo(tenantKey);
  if (!tenant) return NextResponse.json({ error: t(INVALID) }, { status: 400 });
  if (tenant.status !== "active") return NextResponse.json({ error: t("Your organisation's access is currently suspended. Contact Edstellar.") }, { status: 403 });

  return withTenant(tenantKey, async () => {
    const user = await prisma.user.findUnique({ where: { inviteToken: token } });
    if (!user || user.status !== "Invited" || !user.inviteExpires || user.inviteExpires < new Date() || !isRole(user.role)) {
      return NextResponse.json({ error: t(INVALID) }, { status: 400 });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const u = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, status: "Active", active: true, inviteToken: null, inviteExpires: null },
    });
    await registerEmail(u.email, tenantKey);
    const redirect = await startTenantSession(tenantKey, u);
    await logActivity({
      actor: { id: u.id, email: u.email, name: u.name, role: u.role as Role, employeeId: u.employeeId }, category: "Access",
      action: `Activated account via sign-in link (${ROLE_META[u.role as Role].label})`,
      entityType: "User", entityId: u.id, before: { status: "Invited" }, after: { status: "Active" },
    });
    return NextResponse.json({ ok: true, redirect });
  });
}
