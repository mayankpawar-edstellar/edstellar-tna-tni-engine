import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isRole, ROLE_META, homeForPortal } from "@/lib/constants";
import { logActivity } from "@/lib/activity";

// Sign-in link acceptance (BRD §11, v2.1): the invitee sets a password, the account moves
// Invited → Active, the one-time token is cleared and they are signed in.
const schema = z.object({ token: z.string().min(10), password: z.string().min(8, "Use at least 8 characters.") });

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }
  const { token, password } = parsed.data;
  const user = await prisma.user.findUnique({ where: { inviteToken: token } });
  if (!user || user.status !== "Invited" || !user.inviteExpires || user.inviteExpires < new Date() || !isRole(user.role)) {
    return NextResponse.json({ error: "This sign-in link is invalid or has expired. Ask your Programme Admin for a new one." }, { status: 400 });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, status: "Active", active: true, inviteToken: null, inviteExpires: null, lastLoginAt: new Date() },
  });

  const session = await getSession();
  session.user = { id: user.id, email: user.email, name: user.name, role: user.role, employeeId: user.employeeId };
  await session.save();

  await logActivity({
    actor: session.user, category: "Access",
    action: `Activated account via sign-in link (${ROLE_META[user.role].label})`,
    entityType: "User", entityId: user.id,
    before: { status: "Invited" }, after: { status: "Active" },
  });
  return NextResponse.json({ ok: true, redirect: "/" + homeForPortal(ROLE_META[user.role].portal) });
}
