import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { logAiAction } from "@/lib/ai/governance";
import { readStats } from "@/lib/framework/sources";
import { jdStats, cfStats, jdParsedLine, cfDetectedLine, parseLevel, type JdTables } from "@/lib/framework/tables";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Confirm a parsed framework source (BRD v2.1 §6.2) — audited, never automatic.
//  - jd  · "Confirm & hand off": applies the JD tables. On the AI path the reviewer either accepts
//    the tables as parsed (Accept), sends edited tables (Modify), or discards the AI output and
//    uses the structured template (Manual) — each recorded as an AI governance action.
//  - competencyFramework · "Apply to framework": applies the taxonomy + dictionary. Competencies
//    with a missing definition are a warning (routed to the flag queue at build), not a blocker.
const row = z.object({ roleId: z.string().default(""), title: z.string() });
const schema = z.object({
  source: z.enum(["jd", "competencyFramework"]),
  action: z.enum(["confirm", "manual"]).default("confirm"),
  tables: z.object({
    summary: z.array(row.extend({ department: z.string().default(""), level: z.string().default("") })),
    roleSkills: z.array(row.extend({ skill: z.string(), requiredLevel: z.union([z.number(), z.string(), z.null()]).optional(), raw: z.string().optional() })),
    roleComps: z.array(row.extend({ competency: z.string(), requiredLevel: z.union([z.number(), z.string(), z.null()]).optional(), raw: z.string().optional() })),
  }).optional(),
});

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const { source, action } = parsed.data;

    const batch = await prisma.importBatch.findUnique({ where: { organisationId_source: { organisationId: org.id, source } } });
    if (!batch) return NextResponse.json({ error: t("Upload the file first.") }, { status: 400 });
    const st = readStats(batch.statsJson) as Record<string, unknown>;

    // Manual: discard the AI-parsed tables; the structured template is uploaded instead.
    if (action === "manual") {
      await prisma.importBatch.update({ where: { id: batch.id }, data: { status: "not_started", statsJson: null } });
      await logAiAction({ actor: user, step: "JD parsing", action: "Manual", detail: `AI-parsed ${batch.fileName ?? "JDs"} discarded — structured template to be used` });
      return NextResponse.json({ ok: true, status: "not_started" });
    }
    if (st.parsing && !st.tables) return NextResponse.json({ error: t("Still parsing — wait for the AI to finish.") }, { status: 409 });
    if (!st.tables) return NextResponse.json({ error: t("Nothing parsed to confirm. Re-upload the file.") }, { status: 400 });

    if (source === "jd") {
      let tables = st.tables as JdTables;
      let modified = false;
      if (parsed.data.tables) {
        // Modify: the reviewer's edited tables replace the parsed ones (levels re-validated).
        const t = parsed.data.tables;
        tables = {
          summary: t.summary.map((r) => ({ roleId: r.roleId.trim() || r.title.trim(), title: r.title.trim(), department: r.department.trim(), level: r.level.trim() })).filter((r) => r.title),
          roleSkills: t.roleSkills.map((r) => ({ roleId: r.roleId.trim() || r.title.trim(), title: r.title.trim(), skill: r.skill.trim(), requiredLevel: parseLevel(r.requiredLevel), raw: String(r.requiredLevel ?? "") })).filter((r) => r.title && r.skill),
          roleComps: t.roleComps.map((r) => ({ roleId: r.roleId.trim() || r.title.trim(), title: r.title.trim(), competency: r.competency.trim(), requiredLevel: parseLevel(r.requiredLevel), raw: String(r.requiredLevel ?? "") })).filter((r) => r.title && r.competency),
        };
        modified = JSON.stringify(tables) !== JSON.stringify(st.tables);
      }
      const stats = jdStats(tables);
      if (!stats.skillRequirements) return NextResponse.json({ error: t("No role → skill requirements to hand off.") }, { status: 400 });
      await prisma.importBatch.update({
        where: { id: batch.id },
        data: { status: "applied", statsJson: JSON.stringify({ ...st, tables, stats, appliedAt: new Date().toISOString(), modified }) },
      });
      await logActivity({
        actor: user, category: "Data Import",
        action: `Confirm & hand off — Job Descriptions (${batch.fileName ?? "upload"}): ${jdParsedLine(stats)}${stats.levelIssues ? ` · ${stats.levelIssues} missing / invalid required levels to flag` : ""}`,
        entityType: "ImportBatch", entityId: batch.id, after: stats,
      });
      if (st.mode === "ai") await logAiAction({ actor: user, step: "JD parsing", action: modified ? "Modify" : "Accept", detail: `${jdParsedLine(stats)} handed off to the framework` });
      return NextResponse.json({ ok: true, status: "applied", stats, summary: jdParsedLine(stats) });
    }

    const stats = cfStats(st.tables as Parameters<typeof cfStats>[0]);
    await prisma.importBatch.update({ where: { id: batch.id }, data: { status: "applied", statsJson: JSON.stringify({ ...st, stats, appliedAt: new Date().toISOString() }) } });
    await logActivity({
      actor: user, category: "Data Import",
      action: `Apply to framework — Competency framework (${batch.fileName ?? "upload"}): ${cfDetectedLine(stats)}${stats.missingDefinitions ? ` · ${stats.missingDefinitions} missing definition (flagged at build)` : ""}`,
      entityType: "ImportBatch", entityId: batch.id, after: stats,
    });
    return NextResponse.json({ ok: true, status: "applied", stats, summary: cfDetectedLine(stats) });
  });
}
