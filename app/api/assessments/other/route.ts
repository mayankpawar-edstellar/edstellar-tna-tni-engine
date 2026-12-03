import { NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { getOrgSettings } from "@/lib/settings";
import { cycleFlow, OTHER_ASSESSMENT_STATUSES, type OtherAssessment } from "@/lib/rules";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Other Assessments (optional stage). Kept in Organisation.settingsJson.otherAssessments: a plan and
// status per assessment, never individual results, and never an input to the gap ranking.
const text = (max: number) => z.string().trim().max(max);
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add"),
    kind: z.enum(["MBTI", "DISC", "EDSTELLAR", "CUSTOM"]),
    name: text(120).min(1, tx("Give the assessment a name.")),
    provider: text(160).default(""),
    purpose: text(600).default(""),
    audience: text(300).default(""),
    notes: text(2000).default(""),
  }),
  z.object({
    action: z.literal("update"),
    id: z.string().min(1),
    status: z.enum(OTHER_ASSESSMENT_STATUSES).optional(),
    audience: text(300).optional(),
    notes: text(2000).optional(),
    serviceRequestId: z.string().max(60).optional(),
  }),
  z.object({ action: z.literal("remove"), id: z.string().min(1) }),
]);

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const settings = await getOrgSettings(org.id);
    if (!cycleFlow(settings).otherAssessments) {
      return NextResponse.json({ error: t("Other assessments are not part of this cycle. An organisation owner can add them in Organisation Setup → Cycle design.") }, { status: 409 });
    }
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t(parsed.error.issues[0]?.message || "Invalid request.") }, { status: 400 });
    const d = parsed.data;
    let list: OtherAssessment[] = [...settings.otherAssessments];
    let action = "";
    let entityId = "";

    if (d.action === "add") {
      if (d.kind !== "CUSTOM" && list.some((a) => a.kind === d.kind && a.name.toLowerCase() === d.name.toLowerCase())) {
        return NextResponse.json({ error: t("{name} is already in this cycle's plan.", { name: d.name }) }, { status: 400 });
      }
      if (list.length >= 50) return NextResponse.json({ error: t("A cycle can plan up to 50 other assessments.") }, { status: 400 });
      const item: OtherAssessment = {
        id: randomUUID(), kind: d.kind, name: d.name, provider: d.provider, purpose: d.purpose,
        audience: d.audience, status: "Planned", notes: d.notes, serviceRequestId: null,
        addedBy: user.name, addedAt: new Date().toISOString(),
      };
      list.push(item);
      action = `Added ${item.name} to the cycle's other assessments`;
      entityId = item.id;
    } else {
      const cur = list.find((a) => a.id === d.id);
      if (!cur) return NextResponse.json({ error: t("That assessment is no longer in the plan.") }, { status: 404 });
      entityId = cur.id;
      if (d.action === "remove") {
        list = list.filter((a) => a.id !== d.id);
        action = `Removed ${cur.name} from the cycle's other assessments`;
      } else {
        if (d.serviceRequestId) {
          const sr = await prisma.serviceRequest.findFirst({ where: { id: d.serviceRequestId, organisationId: org.id }, select: { id: true } });
          if (!sr) return NextResponse.json({ error: t("Unknown Edstellar Services request.") }, { status: 400 });
        }
        const next: OtherAssessment = {
          ...cur,
          ...(d.status ? { status: d.status } : {}),
          ...(d.audience !== undefined ? { audience: d.audience } : {}),
          ...(d.notes !== undefined ? { notes: d.notes } : {}),
          ...(d.serviceRequestId ? { serviceRequestId: d.serviceRequestId, status: cur.status === "Planned" ? "Requested" : cur.status } : {}),
        };
        list = list.map((a) => (a.id === cur.id ? next : a));
        action = d.serviceRequestId ? `Requested ${cur.name} from Edstellar`
          : next.status !== cur.status ? `Marked ${cur.name} ${next.status}` : `Updated ${cur.name}`;
      }
    }

    await prisma.organisation.update({ where: { id: org.id }, data: { settingsJson: JSON.stringify({ ...settings, otherAssessments: list }) } });
    await logActivity({ actor: user, category: "Assessment", action, entityType: "OtherAssessment", entityId });
    return NextResponse.json({ ok: true, items: list });
  });
}
