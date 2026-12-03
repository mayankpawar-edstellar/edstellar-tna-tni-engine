import { focusGroupsOff, FOCUS_GROUPS_OFF_MSG } from "@/lib/settings";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { assertAiStep, logAiAction } from "@/lib/ai/governance";
import { synthesiseThemes } from "@/lib/ai/fgd-synthesis";
import { computeSurveyAnalysis } from "@/lib/analysis/survey-analysis";
import { startJob } from "@/lib/jobs/runner";
import { logActivity } from "@/lib/activity";
import { cohortLoader } from "@/lib/fgd/cohort";
import { parseAgenda, agendaFinding } from "@/lib/fgd/agenda";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// AI theme synthesis (BRD §6.6). Clusters the captured structured observations into themes;
// falls back to pasted notes if no observations exist. Runs as a background job.
const schema = z.object({ notes: z.string().optional(), focusGroupId: z.string().optional() });

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "fgd.manage", "E");
    const { control } = await assertAiStep("Focus-group synthesis");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    if (await focusGroupsOff(org.id)) return NextResponse.json({ error: t(FOCUS_GROUPS_OFF_MSG) }, { status: 409 });

    const d = schema.safeParse(await req.json().catch(() => ({})));
    const body = d.success ? d.data : {};

    const [skills, comps, analysis, observations] = await Promise.all([
      prisma.skill.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true } }),
      prisma.competency.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true } }),
      computeSurveyAnalysis(org.id),
      prisma.observation.findMany({ where: { organisationId: org.id }, include: { focusGroup: true } }),
    ]);
    const canonical = [...skills.map((s) => s.name), ...comps.map((c) => c.name)];
    // Prefer the Survey Analysis hand-off agenda (Survey.agendaJson); fall back to the live probe list.
    const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" }, select: { agendaJson: true } });
    const agenda = parseAgenda(survey?.agendaJson);
    const findings = agenda.length ? agenda.map((a) => agendaFinding(a)) : analysis.probe.map((p) => `${p.name} (gap ${p.gap}, ${p.criticality})`);

    // Prefer clustering the captured observations; fall back to pasted notes.
    let input = "";
    if (observations.length) {
      input = observations.map((o) => `[${o.focusGroup?.name ?? "session"}] ${o.linkedItemName} · ${o.direction} · root cause: ${o.rootCause} · severity ${o.severity}: ${o.note}`).join("\n");
    } else if ((body.notes ?? "").trim().length >= 20) {
      input = body.notes as string;
    } else {
      return NextResponse.json({ error: t("No observations captured and no notes provided. Capture observations first, or paste notes.") }, { status: 400 });
    }

    const jobId = await startJob("fgd.synthesize", { focusGroupId: body.focusGroupId, observations: observations.length }, async (ctx) => {
      await ctx.setProgress(15);
      const themes = await synthesiseThemes(input, canonical, findings);
      await ctx.setProgress(70);

      const skillByName = new Map(skills.map((s) => [s.name.toLowerCase(), s]));
      const compByName = new Map(comps.map((c) => [c.name.toLowerCase(), c]));
      // Need ids: refetch with ids.
      const skillRows = await prisma.skill.findMany({ where: { organisationId: org.id, retired: false } });
      const compRows = await prisma.competency.findMany({ where: { organisationId: org.id, retired: false } });
      const skillId = new Map(skillRows.map((s) => [s.name.toLowerCase(), s.id]));
      const compId = new Map(compRows.map((c) => [c.name.toLowerCase(), c.id]));

      // Structured cohort per theme (decision 2), derived from the participants of the groups whose
      // observations raised it; the facilitator can edit it on the theme card.
      const cohortOf = await cohortLoader(org.id);
      let created = 0;
      for (const t of themes) {
        const nameLc = t.linkedItemName.toLowerCase();
        let linkedItemType = "net-new", linkedItemKey: string | null = null, domain: string | null = null;
        if (!t.isNetNew && skillByName.has(nameLc)) { linkedItemType = "skill"; linkedItemKey = skillId.get(nameLc) ?? null; }
        else if (!t.isNetNew && compByName.has(nameLc)) { linkedItemType = "competency"; linkedItemKey = compId.get(nameLc) ?? null; }
        const cohort = cohortOf({ linkedItemName: t.linkedItemName, linkedItemType });
        await prisma.theme.create({
          data: {
            organisationId: org.id, focusGroupId: body.focusGroupId ?? null,
            name: t.name, linkedItemType, linkedItemKey, linkedItemName: t.linkedItemName, domain,
            direction: t.direction, severity: t.severity, rootCause: t.rootCause,
            evidenceJson: JSON.stringify(t.observations), affected: t.affected,
            surveyFinding: t.surveyFinding, focusGroupFinding: t.focusGroupFinding, surveyRelation: t.surveyRelation, status: "draft",
            affectedDepartmentsJson: JSON.stringify(cohort.departments), affectedRolesJson: JSON.stringify(cohort.roles), affectedLevelsJson: JSON.stringify(cohort.levels),
          },
        });
        created++;
      }
      await ctx.setProgress(100);
      await logActivity({ actor: user, category: "Focus Groups", action: `AI synthesised ${created} themes from focus-group notes`, entityType: "Organisation", entityId: org.id });
      await logAiAction({ actor: user, step: "Focus-group synthesis", action: control, detail: `synthesised ${created} draft themes` });
      return { created };
    });

    return NextResponse.json({ ok: true, jobId });
  });
}
