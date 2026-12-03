import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, platformDb, withTenant, tenantInfo } from "@/lib/db/prisma";
import { requireApiStaff, handle } from "@/lib/api";
import { startTenantSession } from "@/lib/auth/start-session";
import { issueInvite, issueReset } from "@/lib/auth/invites";
import { setTenantStatus, provisionTenant } from "@/lib/platform/tenants";
import { invalidateTenant } from "@/lib/db/prisma";
import { sendMail } from "@/lib/mail";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Provisioning runs `prisma migrate deploy` for the new organisation's schema; allow it time.
export const maxDuration = 300;

// Edstellar portal actions on an organisation (Edstellar staff only).
// confirmPayment: an Enterprise request is paid → provision the workspace and email the sign-in link.
// upgrade: a Free trial organisation has paid → switch it to Enterprise (unlocks the full report).
const schema = z.object({
  action: z.enum(["enter", "resendInvite", "suspend", "activate", "confirmPayment", "upgrade", "retryProvision"]),
  tenantId: z.string().min(1),
  paymentRef: z.string().trim().max(200).optional().default(""),
});

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const staff = await requireApiStaff();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const { action, tenantId, paymentRef } = parsed.data;
    const tenant = await tenantInfo(tenantId);
    if (!tenant) return NextResponse.json({ error: t("Organisation not found.") }, { status: 404 });
    const staffActor = { id: "", email: staff.email, name: `${staff.name} (Edstellar)`, role: "ADMIN" as const, employeeId: null };

    switch (action) {
      case "enter": {
        if (tenant.status !== "active") return NextResponse.json({ error: t("Activate the organisation before opening its workspace.") }, { status: 400 });
        const redirect = await withTenant(tenantId, async () => {
          let u = await prisma.user.findUnique({ where: { email: staff.email } });
          if (u && !u.isPlatformStaff) throw new Error(tx("This organisation has its own user with your email address — open the workspace with a different Edstellar account."));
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
          if (!sa) return { error: t("This organisation has no Super Admin.") };
          if (sa.status === "Deactivated") return { error: t("The Super Admin account is deactivated.") };
          const link = sa.status === "Invited" ? await issueInvite(sa.id) : await issueReset(sa.id);
          return { ...link, kind: sa.status === "Invited" ? "invitation" : "password reset", email: sa.email };
        });
        if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
        return NextResponse.json({ ok: true, ...r });
      }
      case "confirmPayment":
      case "retryProvision": {
        const row = await platformDb().tenant.findUnique({ where: { id: tenantId } });
        const ok = action === "confirmPayment" ? row?.status === "pending_payment" : row?.status === "failed";
        if (!row || !ok) return NextResponse.json({ error: t("An organisation that is {status} can't be activated.", { status: t(row?.status ?? "missing") }) }, { status: 400 });
        if (action === "confirmPayment") await platformDb().tenant.update({ where: { id: tenantId }, data: { plan: "enterprise", paidAt: new Date(), paymentRef: paymentRef || null } });
        try {
          const sent = await provisionTenant(tenantId);
          return NextResponse.json({ ok: true, ...sent });
        } catch (e) {
          return NextResponse.json({ error: t("Provisioning failed: {error}", { error: e instanceof Error ? e.message.split("\n")[0] : String(e) }) }, { status: 500 });
        }
      }
      case "upgrade": {
        const row = await platformDb().tenant.findUnique({ where: { id: tenantId } });
        if (!row || row.plan !== "trial") return NextResponse.json({ error: t("Only a Free trial organisation can be upgraded.") }, { status: 400 });
        await platformDb().tenant.update({ where: { id: tenantId }, data: { plan: "enterprise", paidAt: new Date(), paymentRef: paymentRef || null } });
        invalidateTenant(tenantId);
        if (row.status === "active" || row.status === "suspended") {
          await withTenant(tenantId, async () => {
            await logActivity({ actor: null, category: "Setup", action: `Upgraded to Enterprise by Edstellar (${staff.email})${paymentRef ? ` — payment ref ${paymentRef}` : ""}` });
          }).catch(() => undefined);
        }
        if (row.superAdminEmail) {
          await sendMail({
            to: row.superAdminEmail,
            subject: `${row.name} is now on Edstellar TNA / TNI Enterprise`,
            text: `Hello ${row.superAdminName ?? ""},\n\nThank you — your payment has been received and ${row.name} is now on Enterprise. Gap analysis, the TNA report, TNI, development plans, learning paths, roadmap and training calendar are unlocked. Everything you did on the Free trial is kept.\n\n— Edstellar`,
          });
        }
        return NextResponse.json({ ok: true });
      }
      case "suspend":
      case "activate": {
        const row = await platformDb().tenant.findUnique({ where: { id: tenantId } });
        if (!row || !["active", "suspended"].includes(row.status)) return NextResponse.json({ error: action === "suspend" ? t("An organisation that is {status} can't be suspended.", { status: t(row?.status ?? "missing") }) : t("An organisation that is {status} can't be activated.", { status: t(row?.status ?? "missing") }) }, { status: 400 });
        await setTenantStatus(tenantId, action === "suspend" ? "suspended" : "active");
        return NextResponse.json({ ok: true });
      }
    }
  });
}
