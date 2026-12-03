import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { generateProgrammes, consolidateRequests } from "@/lib/analysis/tni";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { stepControl, logAiAction } from "@/lib/ai/governance";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate") }),
  // Hand the ranked programme set to the roadmap (§6.10); the TNI then shows "Sent to roadmap".
  z.object({ action: z.literal("sendToRoadmap") }),
  // Record the rules-offered disposition on a consolidated employee request (§6.10).
  z.object({ action: z.literal("disposition"), key: z.string().min(1), disposition: z.string().min(1) }),
]);

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const body = schema.parse(await req.json());

    if (body.action === "generate") {
      assertCan(user, "tni.generate", "F");
      // Deduplication is rules-based here, but it is a governed AI step (BRD §10.4): record the
      // effective control. Manual (No-AI / step off) still runs the rules-based dedup.
      const { control } = await stepControl("Deduplication");
      const n = await generateProgrammes(org.id);
      await logAiAction({ actor: user, step: "Deduplication", action: control, detail: `${n} programme demand items (rules-based)`, entityType: "Organisation", entityId: org.id });
      // Non-training classification is its own governed step: root-cause rules route contradicted needs out of training.
      const nt = await stepControl("Non-training classification");
      await logAiAction({ actor: user, step: "Non-training classification", action: nt.control, detail: "contradicted needs routed by root cause (rules-based)", entityType: "Organisation", entityId: org.id });
      await logActivity({ actor: user, category: "TNI", action: `Generated ${n} TNI programme demand items`, entityType: "Organisation", entityId: org.id });
      return NextResponse.json({ ok: true, programmes: n });
    }

    if (body.action === "sendToRoadmap") {
      assertCan(user, "tni.generate", "A");
      const n = await prisma.tniProgramme.count({ where: { organisationId: org.id } });
      if (n === 0) return NextResponse.json({ error: t("Generate programmes before sending the TNI to the roadmap.") }, { status: 409 });
      const at = new Date();
      await prisma.organisation.update({ where: { id: org.id }, data: { tniSentToRoadmapAt: at } });
      await logActivity({ actor: user, category: "TNI", action: `Sent the TNI to the roadmap (${n} ranked programmes)`, entityType: "Organisation", entityId: org.id, after: { sentAt: at.toISOString(), programmes: n } });
      return NextResponse.json({ ok: true, sentAt: at.toISOString() });
    }

    // disposition
    assertCan(user, "tni.generate", "A");
    const items = await consolidateRequests(org.id);
    const item = items.find((i) => i.key === body.key);
    if (!item) return NextResponse.json({ error: t("Request not found.") }, { status: 404 });
    if (body.disposition !== item.offered) return NextResponse.json({ error: t("This request can only be dispositioned as “{offered}”.", { offered: item.offered }) }, { status: 400 });
    const before = item.disposition;
    const data = {
      name: item.what, requesters: item.count, departmentsJson: JSON.stringify(item.departments), reason: item.reason,
      matchClass: item.match === "gap" ? "matches" : item.match, matchedProgrammeId: item.matchedProgrammeId,
      disposition: item.offered, decidedByName: user.name, decidedAt: new Date(),
    };
    const row = await prisma.tniRequestItem.upsert({
      where: { organisationId_key: { organisationId: org.id, key: item.key } },
      update: data, create: { organisationId: org.id, key: item.key, ...data },
    });
    await logActivity({ actor: user, category: "TNI", action: `Request disposition: “${item.what}” (${item.count} requester${item.count === 1 ? "" : "s"}) → ${item.offered}`, entityType: "TniRequestItem", entityId: row.id, before, after: item.offered });
    const recipients = await prisma.user.findMany({ where: { employeeId: { in: item.requesterIds } }, select: { id: true } });
    if (recipients.length) {
      await notify({
        event: "tni.request.disposition", title: `Your development request “${item.what}”: ${item.offered}`,
        body: item.match === "gap" ? `It matches a measured gap (${item.matchTo}) and is folded into that programme.` : item.offered === "Send to IDPs" ? "It will be picked up in your development plan." : item.offered === "Propose as programme" ? "It is being proposed as a new programme." : "It has been routed for review.",
        recipientIds: recipients.map((r) => r.id), payload: { key: item.key, disposition: item.offered },
        link: item.offered === "Send to IDPs" ? "me_plan" : undefined,
      });
    }
    return NextResponse.json({ ok: true, disposition: item.offered });
  });
}
