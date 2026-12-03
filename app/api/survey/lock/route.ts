import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Validate & lock / unlock the survey instrument (prototype v2.0). The HR Head — the competent
// authority — reviews every role's questionnaire and locks it; only then can the Programme Admin
// deploy. Unlocking reopens the questions for revision and recalls a live survey until re-approved.
const schema = z.object({ action: z.enum(["lock", "unlock"]) });

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.lock", "A"); // HR Head only
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete setup first.") }, { status: 400 });

    const { action } = schema.parse(await req.json().catch(() => ({})));
    const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
    if (!survey || !survey.generatedAt) return NextResponse.json({ error: t("Generate the survey questions before validating them.") }, { status: 409 });

    if (action === "lock") {
      if (survey.instrumentLocked) return NextResponse.json({ error: t("The instrument is already locked.") }, { status: 409 });
      await prisma.survey.update({ where: { id: survey.id }, data: { instrumentLocked: true, lockedByName: `${user.name} · ${ROLE_META[user.role].label}`, lockedAt: new Date() } });
      await logActivity({ actor: user, category: "Survey", action: "Validated & locked survey instrument — all role questionnaires approved for deployment", entityType: "Survey", entityId: survey.id });
      await notify({ event: "survey.instrument.locked", title: tx("Survey instrument locked — ready to deploy"), link: "survey", recipientRoles: ["PROGRAM_ADMIN"], body: "The HR Head has validated the questionnaires for every role. You can deploy the survey now." });
      return NextResponse.json({ ok: true, locked: true });
    }

    if (!survey.instrumentLocked) return NextResponse.json({ error: t("The instrument isn't locked.") }, { status: 409 });
    if (survey.status === "closed") return NextResponse.json({ error: t("The survey window has closed — the instrument can no longer be unlocked.") }, { status: 409 });
    const wasLive = survey.status === "live";
    await prisma.survey.update({ where: { id: survey.id }, data: { instrumentLocked: false, lockedByName: null, lockedAt: null, ...(wasLive ? { status: "draft" } : {}) } });
    await logActivity({ actor: user, category: "Survey", action: wasLive ? "Unlocked survey instrument for revision — survey recalled pending re-approval" : "Unlocked survey instrument for revision", entityType: "Survey", entityId: survey.id });
    await notify({ event: "survey.instrument.unlocked", title: tx("Survey instrument unlocked for revision"), link: "survey", recipientRoles: ["PROGRAM_ADMIN"], body: wasLive ? "The live survey has been recalled. It must be re-approved by the HR Head before it is deployed again." : "The questionnaires are open for revision and must be re-approved before deployment." });
    if (wasLive) {
      await notify({ event: "survey.recalled", title: tx("The assessment has been paused"), link: "me_survey", recipientRoles: ["EMPLOYEE", "MANAGER", "DEPT_HEAD"], body: "The survey is being revised. Your saved answers are kept; you'll be notified when it reopens." });
    }
    return NextResponse.json({ ok: true, locked: false, recalled: wasLive });
  });
}
