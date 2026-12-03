import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { currentSurvey, DAY_MS, DEFAULT_WINDOW_DAYS } from "@/lib/survey/cycle";
import { maybeRunScheduledReminders } from "@/lib/jobs/reminders";
import { getT } from "@/lib/i18n/server";

// Create/configure the survey (Programme Admin). The survey can only be built once the framework
// is locked (BRD §11.5). The admin sets questions per skill / per competency and generates the
// questions (prototype v2.0); once the HR Head has locked the instrument it is read-only.
// v2.1: rating sources (self / manager; 360° is out of scope this cycle), the window (close defaults
// to open + 21 days) and the reminder cadence (default every 3 days) are configured here too.
const schema = z.object({
  action: z.enum(["configure", "generate"]).optional().default("configure"),
  qPerSkill: z.number().int().min(1).max(5).optional(),
  qPerComp: z.number().int().min(1).max(8).optional(),
  selfEnabled: z.boolean().optional(),
  managerEnabled: z.boolean().optional(),
  opensAt: z.string().optional(),
  closesAt: z.string().optional(),
  reminderEveryDays: z.number().int().min(1).max(14).optional(),
});

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ survey: null });
    const survey = await currentSurvey(org.id);
    if (survey) await maybeRunScheduledReminders(survey);
    return NextResponse.json({ survey });
  });
}

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete setup first.") }, { status: 400 });

    const locked = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true, status: "locked" } });
    if (!locked) return NextResponse.json({ error: t("The framework must be locked before a survey can be built (BRD §11.5).") }, { status: 409 });

    const d = schema.parse(await req.json().catch(() => ({})));
    const existing = await currentSurvey(org.id);
    if (existing?.instrumentLocked && (d.action === "generate" || d.qPerSkill !== undefined || d.qPerComp !== undefined)) {
      return NextResponse.json({ error: t("The instrument is locked by the HR Head — unlock it to change the questions.") }, { status: 409 });
    }
    const nextSelf = d.selfEnabled ?? existing?.selfEnabled ?? true;
    const nextMgr = d.managerEnabled ?? existing?.managerEnabled ?? true;
    if (!nextSelf && !nextMgr) {
      return NextResponse.json({ error: t("At least one rating source (self or manager) must be on.") }, { status: 400 });
    }
    if ((d.selfEnabled !== undefined || d.managerEnabled !== undefined) && existing && existing.status !== "draft") {
      return NextResponse.json({ error: t("Rating sources can't be changed once the survey is deployed.") }, { status: 409 });
    }

    // Window: close defaults to open + 21 days; close must be after open and not in the past.
    let opensAt: Date | undefined, closesAt: Date | undefined;
    if (d.opensAt !== undefined || d.closesAt !== undefined) {
      if (existing?.status === "closed") return NextResponse.json({ error: t("The survey window has closed.") }, { status: 409 });
      opensAt = d.opensAt ? new Date(d.opensAt) : existing?.opensAt ?? new Date();
      if (existing?.status === "live" && existing.opensAt) opensAt = existing.opensAt; // a live survey keeps its open date
      closesAt = d.closesAt ? new Date(d.closesAt) : new Date(opensAt.getTime() + DEFAULT_WINDOW_DAYS * DAY_MS);
      if (isNaN(opensAt.getTime()) || isNaN(closesAt.getTime())) return NextResponse.json({ error: t("Enter valid open and close dates.") }, { status: 400 });
      if (closesAt.getTime() <= opensAt.getTime()) return NextResponse.json({ error: t("The close date must be after the open date.") }, { status: 400 });
      if (closesAt.getTime() <= Date.now()) return NextResponse.json({ error: t("The close date must be in the future.") }, { status: 400 });
    }

    const data = {
      frameworkVersion: locked.version,
      selfEnabled: nextSelf,
      managerEnabled: nextMgr,
      ...(d.qPerSkill !== undefined ? { qPerSkill: d.qPerSkill } : {}),
      ...(d.qPerComp !== undefined ? { qPerComp: d.qPerComp } : {}),
      ...(d.action === "generate" ? { generatedAt: new Date() } : {}),
      ...(opensAt ? { opensAt } : {}),
      ...(closesAt ? { closesAt } : {}),
      ...(d.reminderEveryDays !== undefined ? { reminderEveryDays: d.reminderEveryDays } : {}),
    };
    const survey = existing
      ? await prisma.survey.update({ where: { id: existing.id }, data })
      : await prisma.survey.create({ data: { organisationId: org.id, ...data } });

    const action = d.action === "generate"
      ? `${existing?.generatedAt ? "Regenerated" : "Generated"} survey questions (${survey.qPerSkill}/skill, ${survey.qPerComp}/competency) from Framework ${locked.version}`
      : d.qPerSkill !== undefined || d.qPerComp !== undefined
        ? `Set questions per skill to ${survey.qPerSkill} and per competency to ${survey.qPerComp}`
        : closesAt
          ? `Set the survey window: opens ${survey.opensAt?.toISOString().slice(0, 10)}, closes ${survey.closesAt?.toISOString().slice(0, 10)}`
          : d.reminderEveryDays !== undefined
            ? `Set reminder cadence to every ${survey.reminderEveryDays} day${survey.reminderEveryDays === 1 ? "" : "s"}`
            : d.selfEnabled !== undefined || d.managerEnabled !== undefined
              ? `Set rating sources: self ${survey.selfEnabled ? "on" : "off"}, manager ${survey.managerEnabled ? "on" : "off"}`
              : existing ? "Updated survey configuration" : "Created survey from locked framework";
    const before = existing ? { opensAt: existing.opensAt, closesAt: existing.closesAt, reminderEveryDays: existing.reminderEveryDays, selfEnabled: existing.selfEnabled, managerEnabled: existing.managerEnabled } : undefined;
    const after = { opensAt: survey.opensAt, closesAt: survey.closesAt, reminderEveryDays: survey.reminderEveryDays, selfEnabled: survey.selfEnabled, managerEnabled: survey.managerEnabled };
    await logActivity({ actor: user, category: "Survey", action, entityType: "Survey", entityId: survey.id, before, after });
    return NextResponse.json({ ok: true, survey });
  });
}
