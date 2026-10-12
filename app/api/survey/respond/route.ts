import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";

// Save/submit a self-assessment or manager rating (BRD §6.4). Scope-guarded: an employee may
// only respond for themselves; a manager only for reports in scope.
const schema = z.object({
  employeeId: z.string(),
  raterType: z.enum(["self", "manager"]),
  // A skill asked more than once (Survey.qPerSkill > 1) sends its individual `answers`; the stored
  // level is their average. Individual ratings are on the half-step scale (BRD §6.4a).
  ratings: z.array(z.object({
    itemType: z.enum(["skill", "competency"]),
    itemKey: z.string(),
    level: z.number().min(1).max(4),
    answers: z.array(z.number().min(1).max(4).refine((v) => Number.isInteger(v * 2), "Ratings are whole or half levels")).optional(),
  })),
  devRequest: z.object({ what: z.string(), why: z.string().optional(), format: z.string().optional() }).optional(),
  submit: z.boolean().optional(),
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const survey = await prisma.survey.findFirst({ where: { organisationId: org.id, status: "live" }, orderBy: { createdAt: "desc" } });
    if (!survey) return NextResponse.json({ error: "The survey is not live." }, { status: 409 });

    const d = schema.parse(await req.json());

    // Authorisation by rater type (RBAC + row-level scope).
    if (d.raterType === "self") {
      assertCan(user, "survey.self", "E");
      if (user.employeeId !== d.employeeId) return NextResponse.json({ error: "You can only submit your own self-assessment." }, { status: 403 });
    } else {
      assertCan(user, "survey.manager", "E");
      const ok = await canAccessEmployee(user, d.employeeId); // team (manager) / dept (dept head)
      if (!ok) return NextResponse.json({ error: "That person is not in your team." }, { status: 403 });
    }

    const response = await prisma.surveyResponse.upsert({
      where: { surveyId_employeeId_raterType: { surveyId: survey.id, employeeId: d.employeeId, raterType: d.raterType } },
      update: {},
      create: { surveyId: survey.id, employeeId: d.employeeId, raterType: d.raterType },
    });

    for (const r of d.ratings) {
      let level = r.level;
      let answersJson: string | null = null;
      if (r.itemType === "skill" && survey.qPerSkill > 1) {
        if (!r.answers || r.answers.length !== survey.qPerSkill) {
          return NextResponse.json({ error: `Each skill needs ${survey.qPerSkill} proficiency ratings.` }, { status: 400 });
        }
        level = Math.round((r.answers.reduce((a, b) => a + b, 0) / r.answers.length) * 100) / 100;
        answersJson = JSON.stringify(r.answers);
      }
      await prisma.rating.upsert({
        where: { responseId_itemType_itemKey: { responseId: response.id, itemType: r.itemType, itemKey: r.itemKey } },
        update: { level, answersJson },
        create: { responseId: response.id, itemType: r.itemType, itemKey: r.itemKey, level, answersJson },
      });
    }

    if (d.raterType === "self" && d.devRequest?.what?.trim()) {
      await prisma.devRequest.create({ data: { surveyId: survey.id, employeeId: d.employeeId, what: d.devRequest.what, why: d.devRequest.why ?? null, format: d.devRequest.format ?? null } });
    }

    if (d.submit) {
      await prisma.surveyResponse.update({ where: { id: response.id }, data: { status: "submitted", submittedAt: new Date() } });
    }

    const saved = await prisma.rating.count({ where: { responseId: response.id } });
    return NextResponse.json({ ok: true, saved, submitted: !!d.submit });
  });
}
