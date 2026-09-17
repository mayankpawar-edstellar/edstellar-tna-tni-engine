import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { isConfigured } from "@/lib/ai/provider";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { generateLearningPath } from "@/lib/ai/learning-path";
import { logActivity } from "@/lib/activity";

const schema = z.object({ employeeId: z.string() });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "paths.edit", "V");
    if (!isConfigured()) return NextResponse.json({ error: "AI is not configured." }, { status: 503 });
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const { employeeId } = schema.parse(await req.json());

    // Scope: employee = own; manager = reports; admin/hr = org.
    if (user.role === "EMPLOYEE" && user.employeeId !== employeeId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if ((user.role === "MANAGER" || user.role === "DEPT_HEAD") && !(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: "Not in your team." }, { status: 403 });

    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return NextResponse.json({ error: "Employee not found" }, { status: 404 });

    const gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.employeeId === employeeId && g.gap > 0);
    if (gaps.length === 0) return NextResponse.json({ error: "This employee has no open gaps to sequence." }, { status: 409 });

    const steps = await generateLearningPath(
      employee.fullName, employee.jobRole,
      gaps.map((g) => ({ name: g.name, itemType: g.itemType, current: g.current, required: g.required, criticality: g.criticality })),
      employee.availableTrainingDays
    );

    const path = await prisma.learningPath.upsert({
      where: { organisationId_employeeId: { organisationId: org.id, employeeId } },
      update: { generatedByAI: true },
      create: { organisationId: org.id, employeeId, generatedByAI: true },
    });
    await prisma.learningStep.deleteMany({ where: { pathId: path.id } });
    await prisma.learningStep.createMany({
      data: steps.map((s) => ({ pathId: path.id, order: s.order, title: s.title, itemName: s.itemName, currentLevel: s.currentLevel, targetLevel: s.targetLevel, intervention: s.intervention, quarter: s.quarter, prerequisite: s.prerequisite })),
    });

    await logActivity({ actor: user, category: "Report", action: `Generated AI learning path for ${employee.fullName} (${steps.length} steps)`, entityType: "LearningPath", entityId: path.id });
    return NextResponse.json({ ok: true, steps: steps.length });
  });
}
