import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { importReadiness } from "@/lib/sanitise/context";
import { getT } from "@/lib/i18n/server";

// Acknowledge a Data Context Meter in Review (BRD §7.2: progress to the framework is gated on a
// Ready or acknowledged-Review state). The acknowledgement is tied to the score it was given on,
// so a later apply that changes the meter needs a fresh one. Audited.
export async function POST() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "data.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const r = await importReadiness(org);
    if (!r.meter) return NextResponse.json({ error: t("Apply the employee master first.") }, { status: 400 });
    if (r.meter.band !== "Review") return NextResponse.json({ error: t("The meter is {band} — only a Review meter can be acknowledged.", { band: r.meter.band }) }, { status: 400 });

    const batch = await prisma.importBatch.findUnique({ where: { organisationId_source: { organisationId: org.id, source: "employeeMaster" } } });
    let stats: Record<string, unknown> = {};
    try { stats = batch?.statsJson ? JSON.parse(batch.statsJson) : {}; } catch { stats = {}; }
    stats.meterAck = { score: r.meter.score, by: user.name, at: new Date().toISOString() };
    await prisma.importBatch.update({ where: { organisationId_source: { organisationId: org.id, source: "employeeMaster" } }, data: { statsJson: JSON.stringify(stats) } });
    await logActivity({
      actor: user, category: "Data Import",
      action: `Acknowledged Data Context Meter in Review (${r.meter.score}%) to continue to the Framework`,
      entityType: "ImportBatch", entityId: org.id, after: r.meter,
    });
    return NextResponse.json({ ok: true });
  });
}
