import { NextResponse } from "next/server";
import { platformDb, currentTenant } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { isFullAccess } from "@/lib/auth/rbac";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { sendMail } from "@/lib/mail";
import { getT } from "@/lib/i18n/server";

// A Free trial organisation asks Edstellar for Enterprise. Edstellar raises the invoice, confirms
// payment in the Edstellar portal, and the full report unlocks (no data is lost or re-entered).
export async function POST() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    if (!isFullAccess(user.role)) return NextResponse.json({ error: t("Only a Super Admin or Admin can request the Enterprise upgrade.") }, { status: 403 });
    const { tenantId } = await currentTenant();
    const db = platformDb();
    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) return NextResponse.json({ error: t("Organisation not found.") }, { status: 404 });
    if (tenant.plan !== "trial") return NextResponse.json({ error: t("This organisation is already on Enterprise.") }, { status: 400 });
    if (tenant.upgradeRequestedAt) return NextResponse.json({ ok: true, requestedAt: tenant.upgradeRequestedAt.toISOString(), already: true });

    const at = new Date();
    await db.tenant.update({ where: { id: tenantId }, data: { upgradeRequestedAt: at } });
    const org = await getActiveOrg();
    await logActivity({ actor: user, category: "Setup", action: `Enterprise upgrade requested by ${user.name} (${user.email})`, entityType: "Organisation", entityId: org?.id });
    // Tell Edstellar (staff emails are English; the portal shows the request too).
    const staff = await db.platformUser.findMany({ where: { active: true }, select: { email: true } });
    for (const s of staff) {
      await sendMail({
        to: s.email,
        subject: `Enterprise upgrade requested — ${tenant.name}`,
        text: `${tenant.name} (Free trial) has asked to upgrade to Enterprise.\n\nRequested by: ${user.name} <${user.email}>\n\nSend the invoice / payment link, then confirm the payment in the Edstellar portal (Organisations → Details → "Payment received — upgrade to Enterprise") to unlock the full report.`,
      });
    }
    return NextResponse.json({ ok: true, requestedAt: at.toISOString() });
  });
}
