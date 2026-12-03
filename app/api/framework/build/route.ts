import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle, errorText } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { assertAiStep, logAiAction, AiStepManualError } from "@/lib/ai/governance";
import { parseJobDescriptions, parseCompetencyFramework, toJdTables, type StrategicContext } from "@/lib/ai/framework-parser";
import { buildFramework } from "@/lib/framework/build";
import { loadSources, buildGate, sourceNote } from "@/lib/framework/sources";
import type { CfTables } from "@/lib/framework/tables";
import { startJob } from "@/lib/jobs/runner";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Build the framework (BRD v2.1 §6.2).
//  - From imports (default, `useUploaded`): the Programme Admin continues from the import hub with
//    all three sources applied (employee master, JD tables, framework workbook) and the Data
//    Context Meter Ready or an acknowledged Review. Runs once per cycle: a rebuild needs explicit
//    confirmation (`confirmRebuild`) and discards every Draft edit; it is refused once the framework
//    has been locked or a survey built. Creates "v1 (draft)", unlocked, with a version note naming
//    its sources; audited.
//  - Free text (`jdText`): AI "JD parsing" MERGES extra roles / skills into the Draft framework
//    (never overwrites), governed by AI & Deployment (BRD §10.4).
const schema = z.object({
  useUploaded: z.boolean().optional(),
  confirmRebuild: z.boolean().optional(),
  acknowledgedReview: z.boolean().optional(),
  jdText: z.string().optional(),
  compText: z.string().optional(),
});

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.build", "F"); // Programme Admin only (BRD §11.5)
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });

    const body = schema.safeParse(await req.json().catch(() => ({})));
    const d = body.success ? body.data : {};
    const sources = await loadSources(org.id);

    // ---------------------------------------------------------------- free-text merge (AI)
    if (!d.useUploaded && (d.jdText || "").trim()) {
      const current = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
      if (current?.status === "locked") return NextResponse.json({ error: t("The framework is locked. Unlock & new version before merging more job descriptions.") }, { status: 409 });
      let control: string;
      try {
        control = (await assertAiStep("JD parsing")).control;
      } catch (e) {
        if (e instanceof AiStepManualError) {
          await logAiAction({ actor: user, step: "JD parsing", action: "Manual", detail: "framework built from the structured JD workbook / by hand" });
          return NextResponse.json({ error: t("{message} Upload the structured JD workbook to build without AI, or add skills and competencies by hand.", { message: errorText(t, e) }), manual: true }, { status: 409 });
        }
        throw e;
      }
      const strategic: StrategicContext = {
        vision: org.vision, goals: org.goals, priorities: org.priorities,
        standards: (() => { try { return JSON.parse(org.standardsJson || "[]") as string[]; } catch { return []; } })(),
      };
      const jdText = d.jdText!, compText = d.compText || "";
      const jobId = await startJob("framework.build", { mode: "ai-merge" }, async (ctx) => {
        await ctx.setProgress(10);
        const parsed = await parseJobDescriptions(jdText, strategic);
        await ctx.setProgress(55);
        let cf: CfTables | null = sources.cf.tables;
        if (compText.trim()) {
          try {
            const comps = await parseCompetencyFramework(compText);
            cf = { taxonomy: cf?.taxonomy || [], dictionary: comps.map((c) => ({ competency: c.name, definition: c.definition || "", category: c.category || "", statements: c.statements.slice(0, 3), status: c.definition ? "valid" as const : "missing definition" as const })) };
          } catch (e) { if (!(e instanceof AiStepManualError)) throw e; }
        }
        await ctx.setProgress(75);
        const stats = await buildFramework(org.id, { jd: toJdTables(parsed), cf, mode: "merge", source: "ai", sourceNote: `Merged ${parsed.roles.length} AI-parsed job descriptions`, aiFlags: parsed.flags });
        await ctx.setProgress(100);
        await logActivity({
          actor: user, category: "Framework",
          action: `Merged AI-parsed job descriptions into the draft framework: ${stats.skills} new skills, ${stats.roles} roles, ${stats.competencies} new competencies, ${stats.flags} flags`,
          entityType: "Organisation", entityId: org.id, after: stats,
        });
        await logAiAction({ actor: user, step: "JD parsing", action: control as "Accept" | "Modify", detail: `${stats.skills} skills proposed for review` });
        return stats;
      });
      return NextResponse.json({ ok: true, jobId, mode: "ai" });
    }

    // ---------------------------------------------------------------- build from imports
    const gate = buildGate(org.setupComplete, sources, !!d.acknowledgedReview, t);
    if (gate) return NextResponse.json({ error: gate.error, needsAck: gate.needsAck }, { status: 409 });

    const [versions, skillCount, survey] = await Promise.all([
      prisma.frameworkVersion.findMany({ where: { organisationId: org.id }, select: { status: true, lockedAt: true } }),
      prisma.skill.count({ where: { organisationId: org.id } }),
      prisma.survey.findFirst({ where: { organisationId: org.id }, select: { id: true } }),
    ]);
    const built = skillCount > 0 || versions.length > 0;
    if (built) {
      if (versions.some((v) => v.status === "locked" || v.lockedAt)) {
        return NextResponse.json({ error: t("The framework has been locked this cycle — it can't be rebuilt from the imports. Use Unlock & new version to change it.") }, { status: 409 });
      }
      if (survey) return NextResponse.json({ error: t("A survey has been built from this framework — it can't be rebuilt this cycle.") }, { status: 409 });
      if (!d.confirmRebuild) {
        return NextResponse.json({ error: t("The framework has already been built this cycle. Rebuilding discards every Draft edit — confirm to rebuild."), needsConfirm: true }, { status: 409 });
      }
    }

    const note = sourceNote(sources);
    const jdTables = sources.jd.tables!, cfTables = sources.cf.tables;
    const jobId = await startJob("framework.build", { mode: built ? "rebuild" : "build" }, async (ctx) => {
      await ctx.setProgress(15);
      const stats = await buildFramework(org.id, { jd: jdTables, cf: cfTables, mode: "fresh", source: sources.jd.mode === "ai" ? "ai" : "structured", sourceNote: note, aiFlags: sources.jd.aiFlags });
      await ctx.setProgress(100);
      await logActivity({
        actor: user, category: "Framework",
        action: `${built ? "Rebuilt (Draft edits discarded)" : "Built"} framework v1 (draft) from imports: ${stats.skills} skills (${stats.uncategorised} uncategorised), ${stats.roles} roles, ${stats.competencies} competencies, ${stats.flags} flags`,
        entityType: "Organisation", entityId: org.id,
        after: { ...stats, note, acknowledgedReview: sources.employee.meter?.band === "Review" ? true : undefined },
      });
      return stats;
    });
    return NextResponse.json({ ok: true, jobId, mode: "rules" });
  });
}
