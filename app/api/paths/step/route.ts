import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { can } from "@/lib/auth/rbac";
import { logAiAction } from "@/lib/ai/governance";
import { logActivity } from "@/lib/activity";
import { getActiveOrg } from "@/lib/org";
import { getOrgSettings } from "@/lib/settings";
import { INTERVENTIONS, stepDuration } from "@/lib/rules";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Accept / Modify / Manual a learning-path step (BRD §6.10). Modify edits are saved immediately and
// protected by isModified. Decision 8: only paths.edit "E" (the manager, for their team) reviews;
// the employee may only PROPOSE a change to their own path (pending until the manager accepts or
// rejects it); Department Heads are view-only.
const values = {
  intervention: z.enum(INTERVENTIONS).optional(),
  targetLevel: z.number().int().min(1).max(4).optional(),
  quarter: z.enum(["Q1", "Q2", "Q3", "Q4"]).optional(),
};
const schema = z.object({
  stepId: z.string(),
  status: z.enum(["accept", "modify", "manual"]).optional(),
  ...values,
  /** Employee proposal (own path only). */
  propose: z.object(values).optional(),
  /** Manager decision on a pending proposal. */
  proposal: z.enum(["accept", "reject"]).optional(),
});

type Vals = { intervention?: string; targetLevel?: number; quarter?: string };

export async function PATCH(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    assertCan(user, "paths.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const d = schema.parse(await req.json());
    const step = await prisma.learningStep.findUnique({ where: { id: d.stepId }, include: { path: true } });
    if (!step || step.path.organisationId !== org.id) return NextResponse.json({ error: t("Step not found.") }, { status: 404 });
    // Row-level scope: the step's employee must be in the user's scope (own / team / department / org).
    if (!(await canAccessEmployee(user, step.path.employeeId))) return NextResponse.json({ error: t("Not in your scope.") }, { status: 403 });
    const emp = await prisma.employee.findUnique({ where: { id: step.path.employeeId }, select: { fullName: true } });
    const who = emp?.fullName ?? "employee";
    const settings = await getOrgSettings(org.id);

    // --- Employee proposal (own path) ---
    if (d.propose) {
      if (user.employeeId !== step.path.employeeId) return NextResponse.json({ error: t("You can only propose changes to your own path.") }, { status: 403 });
      const p = d.propose as Vals;
      if (!p.intervention && !p.targetLevel && !p.quarter) return NextResponse.json({ error: t("Nothing proposed.") }, { status: 400 });
      await prisma.learningStep.update({ where: { id: step.id }, data: { proposedJson: JSON.stringify(p), proposalStatus: "pending", proposedByName: user.name } });
      await logActivity({ actor: user, category: "Learning Paths", action: `Proposed a change to step "${step.title}" (${who}) — pending manager review`, entityType: "LearningStep", entityId: step.id, before: pick(step), after: p });
      return NextResponse.json({ ok: true, proposalStatus: "pending" });
    }

    // Everything below is a review action — the manager for their team (paths.edit E).
    if (!can(user.role, "paths.edit", "E")) return NextResponse.json({ error: t("Only the employee's manager can accept, modify or take a step manual. You may propose a change.") }, { status: 403 });

    if (d.proposal) {
      if (step.proposalStatus !== "pending" || !step.proposedJson) return NextResponse.json({ error: t("No pending proposal on this step.") }, { status: 409 });
      const p = JSON.parse(step.proposedJson) as Vals;
      if (d.proposal === "reject") {
        await prisma.learningStep.update({ where: { id: step.id }, data: { proposalStatus: "rejected" } });
        await logActivity({ actor: user, category: "Learning Paths", action: `Rejected ${step.proposedByName ?? "the employee"}'s proposed change to step "${step.title}" (${who})`, entityType: "LearningStep", entityId: step.id, after: p });
        return NextResponse.json({ ok: true });
      }
      const data = applyValues(p, settings.stepDays);
      await prisma.learningStep.update({ where: { id: step.id }, data: { ...data, isModified: true, status: "modify", proposalStatus: "accepted" } });
      await logActivity({ actor: user, category: "Learning Paths", action: `Modify: accepted the proposed change to step "${step.title}" (${who})`, entityType: "LearningStep", entityId: step.id, before: pick(step), after: p });
      await logAiAction({ actor: user, step: "Learning-path generation", action: "Modify", detail: `step "${step.title}" (employee proposal accepted)`, entityType: "LearningStep", entityId: step.id });
      return NextResponse.json({ ok: true });
    }

    const vals: Vals = { intervention: d.intervention, targetLevel: d.targetLevel, quarter: d.quarter };
    const changed = applyValues(vals, settings.stepDays);
    const isEdit = Object.keys(changed).length > 0;
    const data: Record<string, unknown> = { ...changed };
    if (isEdit) { data.isModified = true; data.status = "modify"; }
    if (d.status) data.status = d.status;
    if (!Object.keys(data).length) return NextResponse.json({ error: t("Nothing to change.") }, { status: 400 });
    await prisma.learningStep.update({ where: { id: step.id }, data });

    // Must-log (§10.3): path Accept / Modify / Manual — area "Learning Paths"; also the AI audit trail (§10.4).
    const action = isEdit ? "Modify" : d.status === "manual" ? "Manual" : d.status === "accept" ? "Accept" : "Modify";
    await logActivity({
      actor: user, category: "Learning Paths",
      action: `${action}: step "${step.title}" (${who})${action === "Manual" ? " — planned by hand" : ""}`,
      entityType: "LearningStep", entityId: step.id,
      before: isEdit ? pick(step) : step.status, after: isEdit ? vals : data.status,
    });
    await logAiAction({ actor: user, step: "Learning-path generation", action, detail: `step "${step.title}"`, entityType: "LearningStep", entityId: step.id });
    return NextResponse.json({ ok: true });
  });
}

function applyValues(v: Vals, stepDays: Parameters<typeof stepDuration>[1]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (v.intervention) { out.intervention = v.intervention; out.durationDays = stepDuration(v.intervention, stepDays); }
  if (v.targetLevel) out.targetLevel = v.targetLevel;
  if (v.quarter) out.quarter = v.quarter;
  return out;
}
const pick = (s: { intervention: string; targetLevel: number; quarter: string | null }) => ({ intervention: s.intervention, targetLevel: s.targetLevel, quarter: s.quarter });
