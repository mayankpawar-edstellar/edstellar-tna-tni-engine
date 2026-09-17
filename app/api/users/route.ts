import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { isRole } from "@/lib/constants";
import { logActivity } from "@/lib/activity";

// User management & role assignment (BRD §11.3) — Programme Admin only.
const schema = z.object({ action: z.string() }).passthrough();

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "users.manage", "F"); // Programme Admin only
    const p = schema.parse(await req.json()) as Record<string, unknown>;
    const S = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");

    switch (p.action) {
      case "assignRole": {
        const role = S("role");
        if (!isRole(role)) return NextResponse.json({ error: "Invalid role" }, { status: 400 });
        const u = await prisma.user.update({ where: { id: S("userId") }, data: { role } });
        await logActivity({ actor: user, category: "Access", action: `Assigned role ${role} to ${u.name}`, entityType: "User", entityId: u.id });
        return NextResponse.json({ ok: true });
      }
      case "linkEmployee": {
        const employeeId = S("employeeId") || null;
        try {
          const u = await prisma.user.update({ where: { id: S("userId") }, data: { employeeId } });
          await logActivity({ actor: user, category: "Access", action: `${employeeId ? "Linked" : "Unlinked"} employee record for ${u.name}`, entityType: "User", entityId: u.id });
          return NextResponse.json({ ok: true });
        } catch {
          return NextResponse.json({ error: "That employee record is already linked to another user." }, { status: 409 });
        }
      }
      case "toggleActive": {
        const u = await prisma.user.findUnique({ where: { id: S("userId") } });
        if (!u) return NextResponse.json({ error: "Not found" }, { status: 404 });
        await prisma.user.update({ where: { id: u.id }, data: { active: !u.active } });
        return NextResponse.json({ ok: true });
      }
      case "createUser": {
        const email = S("email").toLowerCase(), name = S("name"), role = S("role");
        if (!email || !name || !isRole(role)) return NextResponse.json({ error: "email, name and a valid role are required" }, { status: 400 });
        const passwordHash = await bcrypt.hash(S("password") || "Password123!", 10);
        try {
          const u = await prisma.user.create({ data: { email, name, role, passwordHash } });
          await logActivity({ actor: user, category: "Access", action: `Created user ${name} (${role})`, entityType: "User", entityId: u.id });
          return NextResponse.json({ ok: true, id: u.id });
        } catch {
          return NextResponse.json({ error: "A user with that email already exists." }, { status: 409 });
        }
      }
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  });
}
