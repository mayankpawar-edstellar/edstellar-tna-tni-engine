import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { logAiAction } from "@/lib/ai/governance";

// Accept / Modify / Manual a learning-path step (BRD §6.10). Modify edits are protected by isModified.
const schema = z.object({
  stepId: z.string(),
  status: z.enum(["accept", "modify", "manual"]).optional(),
  intervention: z.string().optional(),
  targetLevel: z.number().int().min(1).max(4).optional(),
  quarter: z.string().optional(),
});

export async function PATCH(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "paths.edit", "E"); // manager/admin-level edit
    const d = schema.parse(await req.json());
    const data: Record<string, unknown> = {};
    if (d.status) data.status = d.status;
    if (d.intervention) { data.intervention = d.intervention; data.isModified = true; }
    if (d.targetLevel) { data.targetLevel = d.targetLevel; data.isModified = true; }
    if (d.quarter) { data.quarter = d.quarter; data.isModified = true; }
    const step = await prisma.learningStep.update({ where: { id: d.stepId }, data });
    // AI audit trail (BRD §10.4): accepting, editing or taking a step manual is recorded.
    const action = d.status === "manual" ? "Manual" : d.status === "accept" && !data.isModified ? "Accept" : "Modify";
    await logAiAction({ actor: user, step: "Learning-path generation", action, detail: `step "${step.title}"`, entityType: "LearningStep", entityId: step.id });
    return NextResponse.json({ ok: true });
  });
}
