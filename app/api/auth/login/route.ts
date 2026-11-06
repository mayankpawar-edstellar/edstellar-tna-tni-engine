import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isRole, ROLE_META, homeForRole } from "@/lib/constants";
import { logActivity } from "@/lib/activity";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid email or password format." }, { status: 400 });
  }
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  // Constant-ish path: still compare against a dummy hash when the user is missing.
  const hash = user?.passwordHash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidin";
  const ok = await bcrypt.compare(password, hash);

  // Only Active accounts may sign in: Invited users activate via their sign-in link first and
  // Deactivated users are refused (records and audit history are kept) — BRD §11, v2.1.
  if (!user || !ok || !user.active || user.status !== "Active" || !isRole(user.role)) {
    return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
  }

  const session = await getSession();
  session.user = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    employeeId: user.employeeId,
  };
  await session.save();

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await logActivity({
    actor: session.user,
    category: "Access",
    action: `Signed in (${ROLE_META[user.role].label})`,
    entityType: "User",
    entityId: user.id,
  });

  const home = "/" + homeForRole(user.role);
  return NextResponse.json({ ok: true, redirect: home });
}
