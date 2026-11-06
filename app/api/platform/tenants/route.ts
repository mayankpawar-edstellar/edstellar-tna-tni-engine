import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, platformDb, withTenant, tenantInfo } from "@/lib/db/prisma";
import { requireApiStaff, handle } from "@/lib/api";
import { startTenantSession } from "@/lib/auth/start-session";
import { issueInvite, issueReset } from "@/lib/auth/invites";
import { setTenantStatus } from "@/lib/platform/tenants";
import { logActivity } from "@/lib/activity";

// Edstellar portal actions on an organisation (Edstellar staff only).
const schema = z.object({ action: z.enum(["enter", "resendInvite", "suspend", "activate"]), tenantId: z.string().min(1) });

export async function POST(req: Request) {
  return handle(async () => {
    const staff = await requireApiStaff();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const { action, tenantId } = parsed.data;
    const t = await tenantInfo(tenantId);
    if (!t) return NextResponse.json({ error: "Organisation not found." }, { status: 404 });
    const staffActor = { id: "", email: staff.email, name: `${staff.name} (Edstellar)`, role: "ADMIN" as const, employeeId: null };

    switch (action) {
      case "enter": {
        if (t.status !== "active") return NextResponse.json({ error: "Activate the organisation before opening its workspace." }, { status: 400 });
        const redirect = await withTenant(tenantId, async () => {
          let u = await prisma.user.findUnique({ where: { email: staff.email } });
          if (u && !u.isPlatformStaff) throw new Error("This organisation has its own user with your email address — open the workspace with a different Edstellar account.");
          if (!u) u = await prisma.user.create({ data: { email: staff.email, name: `${staff.name} (Edstellar)`, role: "ADMIN", status: "Active", active: true, isPlatformStaff: true, profileCompletedAt: new Date() } });
          else if (u.status !== "Active" || !u.active || u.role !== "ADMIN") u = await prisma.user.update({ where: { id: u.id }, data: { status: "Active", active: true, role: "ADMIN" } });
          const to = await startTenantSession(tenantId, u, true);
          await logActivity({ actor: { ...staffActor, id: u.id }, category: "Access", action: "Edstellar staff opened the workspace", entityType: "User", entityId: u.id });
          return to;
        });
        return NextResponse.json({ ok: true, redirect });
      }
      case "resendInvite": {
        const r = await withTenant(tenantId, async () => {
          const sa = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" }, orderBy: { createdAt: "asc" } });
          if (!sa) return { error: "This organisation has no Super Admin." };
          if (sa.status === "Deactivated") return { error: "The Super Admin account is deactivated." };
          const link = sa.status === "Invited" ? await issueInvite(sa.id) : await issueReset(sa.id);
          return { ...link, kind: sa.status === "Invited" ? "invitation" : "password reset", email: sa.email };
        });
        if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
        return NextResponse.json({ ok: true, ...r });
      }
      case "suspend":
      case "activate": {
        const row = await platformDb().tenant.findUnique({ where: { id: tenantId } });
        if (!row || !["active", "suspended"].includes(row.status)) return NextResponse.json({ error: `An organisation that is ${row?.status ?? "missing"} can't be ${action}d.` }, { status: 400 });
        await setTenantStatus(tenantId, action === "suspend" ? "suspended" : "active");
        return NextResponse.json({ ok: true });
      }
    }
  });
}
