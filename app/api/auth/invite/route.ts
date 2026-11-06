import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma, withTenant, tenantInfo } from "@/lib/db/prisma";
import { isRole, ROLE_META, type Role } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { startTenantSession } from "@/lib/auth/start-session";
import { registerEmail } from "@/lib/platform/directory";

// Sign-in link acceptance (BRD §11, v2.1): the invitee sets a password, the account moves
// Invited → Active, the one-time token is cleared and they are signed in (→ profile form).
const schema = z.object({ t: z.string().min(1), token: z.string().min(10), password: z.string().min(8, "Use at least 8 characters.") });
const INVALID = "This sign-in link is invalid or has expired. Ask your administrator for a new one.";

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  const { t, token, password } = parsed.data;
  const tenant = await tenantInfo(t);
  if (!tenant) return NextResponse.json({ error: INVALID }, { status: 400 });
  if (tenant.status !== "active") return NextResponse.json({ error: "Your organisation's access is currently suspended. Contact Edstellar." }, { status: 403 });

  return withTenant(t, async () => {
    const user = await prisma.user.findUnique({ where: { inviteToken: token } });
    if (!user || user.status !== "Invited" || !user.inviteExpires || user.inviteExpires < new Date() || !isRole(user.role)) {
      return NextResponse.json({ error: INVALID }, { status: 400 });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const u = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, status: "Active", active: true, inviteToken: null, inviteExpires: null },
    });
    await registerEmail(u.email, t);
    const redirect = await startTenantSession(t, u);
    await logActivity({
      actor: { id: u.id, email: u.email, name: u.name, role: u.role as Role, employeeId: u.employeeId }, category: "Access",
      action: `Activated account via sign-in link (${ROLE_META[u.role as Role].label})`,
      entityType: "User", entityId: u.id, before: { status: "Invited" }, after: { status: "Active" },
    });
    return NextResponse.json({ ok: true, redirect });
  });
}
