import { focusGroupsOff, FOCUS_GROUPS_OFF_MSG } from "@/lib/settings";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { computeSurveyAnalysis, toAgenda } from "@/lib/analysis/survey-analysis";
import { currentSurvey } from "@/lib/survey/cycle";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// "Take agenda to focus groups" (BRD §6.5, v2.1): the Survey Analysis probe questions — each with its
// source finding (item, gap, criticality, headcount) and selection reason — are carried into the
// Focus Group module. Stored on Survey.agendaJson as
//   [{ question, item, itemType, itemKey, gap, criticality, headcount, reason }]
// with agendaSentAt, recomputed server-side (never trusted from the client), and logged.
export async function POST() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "E"); // Programme Admin / HR Head
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete setup first.") }, { status: 400 });
    if (await focusGroupsOff(org.id)) return NextResponse.json({ error: t(FOCUS_GROUPS_OFF_MSG) }, { status: 409 });
    const survey = await currentSurvey(org.id);
    if (!survey || survey.status === "draft") return NextResponse.json({ error: t("The survey is not deployed yet.") }, { status: 409 });

    const analysis = await computeSurveyAnalysis(org.id);
    if (!analysis.hasData || analysis.probe.length === 0) return NextResponse.json({ error: t("There are no findings to take to the focus groups yet.") }, { status: 409 });
    const agenda = toAgenda(analysis.probe);
    const sentAt = new Date();
    await prisma.survey.update({ where: { id: survey.id }, data: { agendaJson: JSON.stringify(agenda), agendaSentAt: sentAt } });
    await logActivity({
      actor: user, category: "Survey",
      action: `${survey.agendaSentAt ? "Re-sent" : "Took"} the survey agenda to focus groups — ${agenda.length} probe question${agenda.length === 1 ? "" : "s"} (${agenda.map((a) => a.item).join(", ")})`,
      entityType: "Survey", entityId: survey.id, after: agenda,
    });
    await notify({ event: "survey.agenda.sent", title: tx("Focus-group agenda ready"), body: `${agenda.length} probe questions from the survey analysis are ready for the focus groups.`, recipientRoles: ["FACILITATOR", "PROGRAM_ADMIN"], link: "fgd" });
    return NextResponse.json({ ok: true, agenda, agendaSentAt: sentAt.toISOString() });
  });
}
