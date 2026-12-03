import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { snapHalf } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { getRoleInstrument } from "@/lib/survey/instrument";
import { currentSurvey, windowState } from "@/lib/survey/cycle";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Save/submit a self-assessment or manager rating (BRD §6.4, v2.1). Scope-guarded: an employee may
// only respond for themselves; a manager only for reports in scope. Rules enforced here, not just in
// the form: the window must be open (a submitted form can be updated until it closes, not after);
// every mapped item must be answered before submit; a competency level is the mean of its statement
// scores (Rarely 1 … Consistently 4) rounded to the nearest half-step, ties up; each submission and
// update is written to the Activity Log; a manager update closes an open Department Head send-back.
const half = z.number().min(1).max(4).refine((v) => Number.isInteger(v * 2), tx("Ratings are whole or half levels"));
const schema = z.object({
  employeeId: z.string(),
  raterType: z.enum(["self", "manager"]),
  ratings: z.array(z.object({
    itemType: z.enum(["skill", "competency"]),
    itemKey: z.string(),
    level: z.number().min(1).max(4),
    // skill asked more than once: its individual half-step ratings; competency: its statement scores.
    answers: z.array(z.number().min(1).max(4)).optional(),
  })),
  devRequest: z.object({
    what: z.string().max(500),
    why: z.string().max(1000).optional(),
    format: z.enum(["Classroom", "On-the-job", "Self-paced", "Coaching", ""]).optional(),
  }).optional(),
  submit: z.boolean().optional(),
});

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const survey = await currentSurvey(org.id);
    if (!survey || survey.status === "draft") return NextResponse.json({ error: t("The survey is not live.") }, { status: 409 });
    const w = windowState(survey);
    if (!w.open) return NextResponse.json({ error: t(w.reason ?? "") }, { status: 409 });

    const d = schema.parse(await req.json());
    if (d.raterType === "self" && !survey.selfEnabled) return NextResponse.json({ error: t("Self-assessment is not part of this survey.") }, { status: 409 });
    if (d.raterType === "manager" && !survey.managerEnabled) return NextResponse.json({ error: t("Manager ratings are not part of this survey.") }, { status: 409 });

    // Authorisation by rater type (RBAC + row-level scope).
    if (d.raterType === "self") {
      assertCan(user, "survey.self", "E");
      if (user.employeeId !== d.employeeId) return NextResponse.json({ error: t("You can only submit your own self-assessment.") }, { status: 403 });
    } else {
      assertCan(user, "survey.manager", "E");
      if (user.employeeId && user.employeeId === d.employeeId) return NextResponse.json({ error: t("You can't give yourself a manager rating.") }, { status: 403 });
      const ok = await canAccessEmployee(user, d.employeeId); // team (manager) / dept (dept head)
      if (!ok) return NextResponse.json({ error: t("That person is not in your team.") }, { status: 403 });
    }

    const employee = await prisma.employee.findUnique({ where: { id: d.employeeId }, select: { id: true, fullName: true, jobRole: true } });
    if (!employee) return NextResponse.json({ error: t("Employee not found.") }, { status: 404 });
    const inst = await getRoleInstrument(org.id, employee.jobRole, { qPerSkill: survey.qPerSkill, qPerComp: survey.qPerComp });
    const skillIds = new Set(inst.skills.map((s) => s.skillId));
    const compStmts = new Map(inst.competencies.map((c) => [c.competencyId, c.statements.length]));

    // Resolve each item's stored level from its answers (validated against the instrument).
    const rows: { itemType: "skill" | "competency"; itemKey: string; level: number; answersJson: string | null }[] = [];
    for (const r of d.ratings) {
      if (r.itemType === "skill") {
        if (!skillIds.has(r.itemKey)) return NextResponse.json({ error: t("A rated skill isn't mapped to this role.") }, { status: 400 });
        if (survey.qPerSkill > 1) {
          if (!r.answers || r.answers.length !== survey.qPerSkill || r.answers.some((v) => !half.safeParse(v).success)) {
            return NextResponse.json({ error: t("Each skill needs {qPerSkill} proficiency ratings on the seven-point scale.", { qPerSkill: survey.qPerSkill }) }, { status: 400 });
          }
          rows.push({ itemType: "skill", itemKey: r.itemKey, level: snapHalf(mean(r.answers)), answersJson: JSON.stringify(r.answers) });
        } else {
          if (!half.safeParse(r.level).success) return NextResponse.json({ error: t("Ratings are whole or half levels.") }, { status: 400 });
          rows.push({ itemType: "skill", itemKey: r.itemKey, level: r.level, answersJson: null });
        }
      } else {
        const n = compStmts.get(r.itemKey);
        if (n == null) return NextResponse.json({ error: t("A rated competency isn't mapped to this role.") }, { status: 400 });
        if (!r.answers || r.answers.length !== n || r.answers.some((v) => !Number.isInteger(v))) {
          return NextResponse.json({ error: t("Answer every behavioural statement (Rarely, Sometimes, Often or Consistently).") }, { status: 400 });
        }
        // Mean of the statement scores, rounded to the nearest half-step (ties up).
        rows.push({ itemType: "competency", itemKey: r.itemKey, level: snapHalf(mean(r.answers)), answersJson: JSON.stringify(r.answers) });
      }
    }

    const response = await prisma.surveyResponse.upsert({
      where: { surveyId_employeeId_raterType: { surveyId: survey.id, employeeId: d.employeeId, raterType: d.raterType } },
      update: {},
      create: { surveyId: survey.id, employeeId: d.employeeId, raterType: d.raterType },
      include: { ratings: true },
    });
    const wasSubmitted = response.status === "submitted";
    const previous = new Map(response.ratings.map((r) => [`${r.itemType}:${r.itemKey}`, r.level]));

    for (const r of rows) {
      await prisma.rating.upsert({
        where: { responseId_itemType_itemKey: { responseId: response.id, itemType: r.itemType, itemKey: r.itemKey } },
        update: { level: r.level, answersJson: r.answersJson },
        create: { responseId: response.id, itemType: r.itemType, itemKey: r.itemKey, level: r.level, answersJson: r.answersJson },
      });
    }

    // Development request: one per employee per survey (updated, never duplicated); visible to the manager.
    if (d.raterType === "self" && d.devRequest) {
      const what = d.devRequest.what.trim();
      const existing = await prisma.devRequest.findFirst({ where: { surveyId: survey.id, employeeId: d.employeeId }, orderBy: { createdAt: "desc" } });
      const data = { what, why: d.devRequest.why?.trim() || null, format: d.devRequest.format || null };
      if (what && existing) await prisma.devRequest.update({ where: { id: existing.id }, data });
      else if (what) await prisma.devRequest.create({ data: { surveyId: survey.id, employeeId: d.employeeId, ...data } });
      else if (existing) await prisma.devRequest.deleteMany({ where: { surveyId: survey.id, employeeId: d.employeeId } });
    }

    // Manager update closes an open send-back on that item (the Department Head is told).
    let sendBacksCleared = 0;
    if (d.raterType === "manager") {
      const changed = rows.filter((r) => previous.has(`${r.itemType}:${r.itemKey}`) && previous.get(`${r.itemType}:${r.itemKey}`) !== r.level);
      if (changed.length) {
        const sbs = await prisma.ratingCalibration.findMany({ where: { organisationId: org.id, employeeId: d.employeeId, action: "send_back", OR: changed.map((r) => ({ itemType: r.itemType, itemKey: r.itemKey })) } });
        for (const sb of sbs) {
          const to = rows.find((r) => r.itemType === sb.itemType && r.itemKey === sb.itemKey)!.level;
          await prisma.ratingCalibration.delete({ where: { id: sb.id } });
          await logActivity({
            actor: user, category: "Calibration",
            action: `Send-back cleared by manager update — ${sb.employeeName}'s "${sb.itemName}" revised ${sb.originalLevel}→${to}`,
            entityType: "RatingCalibration", entityId: sb.id,
            before: { kind: "send_back", employeeName: sb.employeeName, itemName: sb.itemName, level: sb.originalLevel, comment: sb.reason },
            after: { kind: "send_back_cleared_by_manager", orgId: org.id, employeeName: sb.employeeName, itemName: sb.itemName, level: to },
          });
          if (sb.byUserId) await notify({ event: "rating.sentback.revised", title: tx("A sent-back rating was revised"), body: `${user.name} revised the rating of ${sb.employeeName} on "${sb.itemName}" from ${sb.originalLevel} to ${to}. The send-back is closed.`, recipientIds: [sb.byUserId], link: `dh_calibration?emp=${encodeURIComponent(sb.employeeName)}` });
          sendBacksCleared++;
        }
      }
    }

    const saved = await prisma.rating.findMany({ where: { responseId: response.id }, select: { itemType: true, itemKey: true } });
    const total = inst.skills.length + inst.competencies.length;
    if (d.submit) {
      // Every mapped item must be answered before a self-assessment or manager rating is submitted.
      const have = new Set(saved.map((r) => `${r.itemType}:${r.itemKey}`));
      const answered = inst.skills.filter((s) => have.has(`skill:${s.skillId}`)).length + inst.competencies.filter((c) => have.has(`competency:${c.competencyId}`)).length;
      if (total === 0 || answered < total) {
        return NextResponse.json({ error: t("Answer every item before submitting ({answered} of {total} items answered). Your answers have been saved as a draft.", { answered, total }) }, { status: 400 });
      }
      await prisma.surveyResponse.update({ where: { id: response.id }, data: { status: "submitted", submittedAt: wasSubmitted ? response.submittedAt ?? new Date() : new Date() } });
    }

    // Each submission and each update to a submitted form is written to the Activity Log.
    if (d.submit || wasSubmitted) {
      const what = d.raterType === "self" ? "self-assessment" : `manager rating of ${employee.fullName}`;
      await logActivity({
        actor: user, category: "Assessment",
        action: `${wasSubmitted ? "Updated" : "Submitted"} ${what} (${total} items)${sendBacksCleared ? ` — ${sendBacksCleared} send-back${sendBacksCleared === 1 ? "" : "s"} cleared` : ""}`,
        entityType: "SurveyResponse", entityId: response.id,
        before: { status: response.status }, after: { status: d.submit || wasSubmitted ? "submitted" : response.status },
      });
    }

    return NextResponse.json({ ok: true, saved: saved.length, total, submitted: !!d.submit || wasSubmitted, sendBacksCleared });
  });
}
