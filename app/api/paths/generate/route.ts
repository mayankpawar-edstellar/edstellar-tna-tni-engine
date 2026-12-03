import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { assertAiStep, logAiAction } from "@/lib/ai/governance";
import { computeEmployeeGaps, priorityScore } from "@/lib/analysis/gaps";
import { generateLearningPath, buildManualPath, selectTopNeeds, type PathNeedInput, type SequenceOpts } from "@/lib/ai/learning-path";
import { getOrgSettings } from "@/lib/settings";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// mode "manual" = the rules-based path (no model call) used when the step is Manual / No-AI.
const schema = z.object({ employeeId: z.string(), mode: z.enum(["ai", "manual"]).optional().default("ai") });

/**
 * Generate / Regenerate a learning path (BRD §6.10, decision 8). Requires paths.edit "E" (the manager
 * for their team per the §11.3 matrix) — Department Heads and employees are view / propose only.
 * Regenerate re-runs sequencing: steps flagged is_modified keep their edits; every other step is
 * replaced and returns to "unreviewed" (or "manual" when built by rule). A rebuild never wipes edits.
 */
export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    assertCan(user, "paths.edit", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const { employeeId, mode } = schema.parse(await req.json());
    if (!(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: t("Not in your team.") }, { status: 403 });
    // Governance gate before any work (BRD §10.4): throws 409 when the step is Manual / No-AI.
    const gov = mode === "ai" ? await assertAiStep("Learning-path generation") : null;

    const employee = await prisma.employee.findFirst({ where: { id: employeeId, organisationId: org.id } });
    if (!employee) return NextResponse.json({ error: t("Employee not found") }, { status: 404 });

    const settings = await getOrgSettings(org.id);
    const gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.employeeId === employeeId && g.gap > 0);
    if (gaps.length === 0) return NextResponse.json({ error: t("This employee has no open gaps to sequence.") }, { status: 409 });

    const all: PathNeedInput[] = gaps.map((g) => ({ name: g.name, itemType: g.itemType, itemKey: g.itemKey, domain: g.domain, current: g.current, required: g.required, criticality: g.criticality, priority: priorityScore(g.gap, g.criticality) }));
    const needs = selectTopNeeds(all, settings.pathTopGaps);
    const opts: SequenceOpts = { capacityDays: employee.availableTrainingDays ?? settings.capacityDays, stepDays: settings.stepDays, quarterCuts: settings.quarterCuts };
    const steps = gov ? await generateLearningPath(employee.fullName, employee.jobRole ?? "", needs, opts) : buildManualPath(needs, opts);

    const existing = await prisma.learningPath.findUnique({ where: { organisationId_employeeId: { organisationId: org.id, employeeId } }, include: { steps: true } });
    const path = await prisma.learningPath.upsert({
      where: { organisationId_employeeId: { organisationId: org.id, employeeId } },
      update: { generatedByAI: !!gov },
      create: { organisationId: org.id, employeeId, generatedByAI: !!gov },
    });

    // Keep modified steps (their edits survive); match them to the new sequence by item.
    const kept = (existing?.steps ?? []).filter((s) => s.isModified);
    const keptByKey = new Map(kept.map((s) => [s.itemKey ?? s.itemName, s]));
    const used = new Set<string>();
    let order = 0;
    const ops = [];
    for (const s of steps) {
      const k = keptByKey.get(s.itemKey) ?? keptByKey.get(s.itemName);
      if (k) {
        used.add(k.id);
        ops.push(prisma.learningStep.update({ where: { id: k.id }, data: { order: order++, prerequisite: s.prerequisite, prerequisiteOrder: s.prerequisiteOrder, kind: s.kind, itemKey: s.itemKey } }));
      } else {
        ops.push(prisma.learningStep.create({ data: {
          pathId: path.id, order: order++, title: s.title, itemName: s.itemName, itemKey: s.itemKey, kind: s.kind,
          currentLevel: s.currentLevel, targetLevel: s.targetLevel, intervention: s.intervention, quarter: s.quarter,
          durationDays: s.durationDays, prerequisite: s.prerequisite, prerequisiteOrder: s.prerequisiteOrder,
          status: gov ? "unreviewed" : "manual",
        } }));
      }
    }
    // Modified steps whose gap fell out of the top set are still kept (appended), never dropped.
    for (const k of kept) if (!used.has(k.id)) ops.push(prisma.learningStep.update({ where: { id: k.id }, data: { order: order++ } }));
    const keepIds = kept.map((k) => k.id);
    await prisma.$transaction([prisma.learningStep.deleteMany({ where: { pathId: path.id, id: { notIn: keepIds } } }), ...ops]);

    const regenerated = !!existing && existing.steps.length > 0;
    const verb = regenerated ? "Regenerated" : gov ? "Generated" : "Built";
    await logActivity({
      actor: user, category: "Learning Paths",
      action: `${verb} ${gov ? "AI" : "manual (rule-built)"} learning path for ${employee.fullName} (${order} steps${kept.length ? `, ${kept.length} modified kept` : ""})`,
      entityType: "LearningPath", entityId: path.id,
    });
    await logAiAction({ actor: user, step: "Learning-path generation", action: gov ? gov.control : "Manual", detail: `${employee.fullName} · ${order} steps`, entityType: "LearningPath", entityId: path.id });
    return NextResponse.json({ ok: true, steps: order, keptModified: kept.length });
  });
}
