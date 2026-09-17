import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";

// Accept / Modify / Manual a learning-path step (BRD §6.10). Modify edits are protected by isModified.
const schema = z.object({
  stepId: z.string(),
  status: z.enum(["accept", "modify", "manual"]).optional(),
  intervention: z.string().optional(),
  targetLevel: z.number().int().min(1).max(5).optional(),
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
    await prisma.learningStep.update({ where: { id: d.stepId }, data });
    return NextResponse.json({ ok: true });
  });
}
