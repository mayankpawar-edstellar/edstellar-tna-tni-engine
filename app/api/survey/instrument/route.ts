import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { getRoleInstrument, getSurveyShape, skillAnswers, compAnswers, subjectMeta } from "@/lib/survey/instrument";
import { currentSurvey, windowState } from "@/lib/survey/cycle";
import { getT } from "@/lib/i18n/server";

// Instrument + existing ratings for one employee & rater. Scope-guarded (manager sees only reports).
export async function GET(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const url = new URL(req.url);
    const employeeId = url.searchParams.get("employeeId") || "";
    const raterType = (url.searchParams.get("raterType") || "manager") as "self" | "manager";

    if (raterType === "self") {
      if (user.employeeId !== employeeId) return NextResponse.json({ error: t("Forbidden") }, { status: 403 });
    } else {
      if (!(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: t("Not in your team.") }, { status: 403 });
    }

    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return NextResponse.json({ error: t("Employee not found") }, { status: 404 });
    const inst = await getRoleInstrument(org.id, employee.jobRole, await getSurveyShape(org.id));

    const survey = await currentSurvey(org.id);
    const active = survey && survey.status !== "draft" ? survey : null;
    const existing = active
      ? await prisma.surveyResponse.findUnique({ where: { surveyId_employeeId_raterType: { surveyId: active.id, employeeId, raterType } }, include: { ratings: true } })
      : null;
    const w = active ? windowState(active) : { open: false, reason: t("The survey is not live.") };

    return NextResponse.json({
      employee: { id: employee.id, name: employee.fullName, meta: await subjectMeta(employee.id) },
      instrument: {
        qPerSkill: inst.qPerSkill,
        skills: inst.skills.map((s) => ({ skillId: s.skillId, name: s.name })),
        competencies: inst.competencies.map((c) => ({ competencyId: c.competencyId, name: c.name, statements: c.statements })),
      },
      initial: {
        skillLevels: Object.fromEntries((existing?.ratings || []).filter((r) => r.itemType === "skill").map((r) => [r.itemKey, r.level])),
        skillAnswers: skillAnswers(existing?.ratings || []),
        compLevels: Object.fromEntries((existing?.ratings || []).filter((r) => r.itemType === "competency").map((r) => [r.itemKey, r.level])),
        compAnswers: compAnswers(existing?.ratings || []),
        submitted: existing?.status === "submitted",
      },
      window: { open: w.open, reason: w.reason, closesAt: active?.closesAt?.toISOString() ?? null },
    });
  });
}
