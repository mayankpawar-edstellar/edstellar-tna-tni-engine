import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { currentSurvey } from "@/lib/survey/cycle";
import { getT } from "@/lib/i18n/server";

// Close the live survey before its close date (e.g. once everyone has responded). The close date
// becomes "now", so the window, the pipeline and Survey analysis all see a closed survey.
export async function POST() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete setup first.") }, { status: 400 });
    const survey = await currentSurvey(org.id);
    if (!survey) return NextResponse.json({ error: t("There is no survey.") }, { status: 409 });
    if (survey.status === "closed") return NextResponse.json({ error: t("The survey is already closed.") }, { status: 409 });
    if (survey.status !== "live") return NextResponse.json({ error: t("Only a live survey can be closed.") }, { status: 409 });

    const now = new Date();
    const res = await prisma.survey.updateMany({ where: { id: survey.id, status: "live" }, data: { status: "closed", closesAt: now } });
    if (res.count !== 1) return NextResponse.json({ error: t("The survey is already closed.") }, { status: 409 });
    await logActivity({
      actor: user, category: "Survey",
      action: `Closed the survey early (was due to close ${survey.closesAt?.toISOString().slice(0, 10) ?? "—"})`,
      entityType: "Survey", entityId: survey.id,
      before: { status: "live", closesAt: survey.closesAt?.toISOString() ?? null }, after: { status: "closed", closesAt: now.toISOString() },
    });
    return NextResponse.json({ ok: true });
  });
}
