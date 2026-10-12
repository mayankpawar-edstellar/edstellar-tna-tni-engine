import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { assertAiStep, logAiAction } from "@/lib/ai/governance";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { generateLearningPath, buildManualPath } from "@/lib/ai/learning-path";
import { logActivity } from "@/lib/activity";

// mode "manual" = the rules-based path (no model call) used when the step is Manual / No-AI.
const schema = z.object({ employeeId: z.string(), mode: z.enum(["ai", "manual"]).optional().default("ai") });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "paths.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const { employeeId, mode } = schema.parse(await req.json());
    // Governance gate before any work (BRD §10.4): throws 409 when the step is Manual / No-AI.
    const gov = mode === "ai" ? await assertAiStep("Learning-path generation") : null;

    // Scope: employee = own; manager = reports; admin/hr = org.
    if (user.role === "EMPLOYEE" && user.employeeId !== employeeId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if ((user.role === "MANAGER" || user.role === "DEPT_HEAD") && !(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: "Not in your team." }, { status: 403 });

    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return NextResponse.json({ error: "Employee not found" }, { status: 404 });

    const gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.employeeId === employeeId && g.gap > 0);
    if (gaps.length === 0) return NextResponse.json({ error: "This employee has no open gaps to sequence." }, { status: 409 });

    const needs = gaps.map((g) => ({ name: g.name, itemType: g.itemType, current: g.current, required: g.required, criticality: g.criticality }));
    const steps = gov ? await generateLearningPath(employee.fullName, employee.jobRole, needs, employee.availableTrainingDays) : buildManualPath(needs);

    const path = await prisma.learningPath.upsert({
      where: { organisationId_employeeId: { organisationId: org.id, employeeId } },
      update: { generatedByAI: !!gov },
      create: { organisationId: org.id, employeeId, generatedByAI: !!gov },
    });
    await prisma.learningStep.deleteMany({ where: { pathId: path.id } });
    await prisma.learningStep.createMany({
      data: steps.map((s) => ({ pathId: path.id, order: s.order, title: s.title, itemName: s.itemName, currentLevel: s.currentLevel, targetLevel: s.targetLevel, intervention: s.intervention, quarter: s.quarter, prerequisite: s.prerequisite, ...(gov ? {} : { status: "manual" }) })),
    });

    await logActivity({ actor: user, category: "Report", action: gov ? `Generated AI learning path for ${employee.fullName} (${steps.length} steps)` : `Built manual learning path for ${employee.fullName} (${steps.length} steps)`, entityType: "LearningPath", entityId: path.id });
    await logAiAction({ actor: user, step: "Learning-path generation", action: gov ? gov.control : "Manual", detail: `${employee.fullName} · ${steps.length} steps`, entityType: "LearningPath", entityId: path.id });
    return NextResponse.json({ ok: true, steps: steps.length });
  });
}
