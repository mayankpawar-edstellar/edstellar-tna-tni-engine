import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle, errorText } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { readWorkbook, documentText, workbookText } from "@/lib/framework/workbook";
import { parseJdWorkbook, parseCfWorkbook, jdStats, cfStats, cfDetectedLine, jdParsedLine } from "@/lib/framework/tables";
import { loadSources } from "@/lib/framework/sources";
import { assertAiStep, logAiAction, AiStepManualError } from "@/lib/ai/governance";
import { parseJobDescriptions, toJdTables } from "@/lib/ai/framework-parser";
import { startJob } from "@/lib/jobs/runner";
import { saveUpload } from "@/lib/storage";
import { getT } from "@/lib/i18n/server";

// Upload a Job-Description source or the framework workbook (BRD v2.1 §6.1/§6.2). The upload is
// parsed straight away and held "in progress" — nothing is applied until the reviewer confirms:
//  - JD workbook (JD Summary / Role-Skill / Role-Competency): shows JDs parsed, skill requirements
//    and distinct skills → "Confirm & hand off" (POST ./confirm).
//  - JD documents (PDF / DOCX / TXT): AI "JD parsing" produces the same three tables in a
//    background job (Accept / Modify / Manual), then "Confirm & hand off".
//  - Framework workbook (Skills Taxonomy / Competency Dictionary): "N domains · N skills · N
//    competencies detected", each competency "valid" or "missing definition" → "Apply to framework".
const SOURCE_LABEL: Record<string, string> = { jd: "Job Descriptions", competencyFramework: "Competency framework" };
// AI JD parsing runs in a background job after the response; allow it time on serverless hosts.
export const maxDuration = 300;

/** Current state of both framework sources (for the intake screens). */
export async function GET() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.import", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const s = await loadSources(org.id);
    return NextResponse.json({ jd: s.jd, cf: s.cf });
  });
}

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });

    const form = await req.formData();
    const source = String(form.get("source") || "");
    if (source !== "jd" && source !== "competencyFramework") {
      return NextResponse.json({ error: t("Unknown source") }, { status: 400 });
    }
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: t("No file provided") }, { status: 400 });

    const buf = Buffer.from(await file.arrayBuffer());
    const sheets = readWorkbook(buf, file.name);
    const save = () => saveUpload(org.id, `${source}-${Date.now()}-${file.name}`, buf, file.type || undefined);
    const hold = async (filePath: string, stats: object) => {
      const data = { status: "in_progress", method: "Upload", fileName: file.name, filePath, statsJson: JSON.stringify(stats) };
      await prisma.importBatch.upsert({ where: { organisationId_source: { organisationId: org.id, source } }, update: data, create: { organisationId: org.id, source, ...data } });
    };

    // ---------------------------------------------------------------- framework workbook
    if (source === "competencyFramework") {
      const cf = sheets ? parseCfWorkbook(sheets) : null;
      if (!cf) return NextResponse.json({ error: t("No Skills Taxonomy (Domain, Skill, Domain Definition) or Competency Dictionary (Competency, Definition) sheet found. Upload the framework workbook (.xlsx or .csv).") }, { status: 400 });
      const stats = cfStats(cf);
      const filePath = await save();
      await hold(filePath, { tables: cf, stats, mode: "structured" });
      await logActivity({ actor: user, category: "Data Import", action: `Uploaded ${SOURCE_LABEL[source]} (${file.name} — ${cfDetectedLine(stats)}${stats.missingDefinitions ? `, ${stats.missingDefinitions} missing definition` : ""})`, entityType: "ImportBatch", entityId: org.id });
      return NextResponse.json({ ok: true, fileName: file.name, status: "in_progress", needsConfirm: true, summary: cfDetectedLine(stats), stats, tables: cf });
    }

    // ---------------------------------------------------------------- structured JD workbook
    const jd = sheets ? parseJdWorkbook(sheets) : null;
    if (jd) {
      const stats = jdStats(jd);
      const filePath = await save();
      await hold(filePath, { tables: jd, stats, mode: "structured" });
      await logActivity({ actor: user, category: "Data Import", action: `Uploaded ${SOURCE_LABEL[source]} (${file.name} — ${jdParsedLine(stats)})`, entityType: "ImportBatch", entityId: org.id });
      return NextResponse.json({ ok: true, fileName: file.name, status: "in_progress", needsConfirm: true, mode: "structured", summary: jdParsedLine(stats), stats, tables: jd });
    }

    // ---------------------------------------------------------------- JD documents → AI parsing
    const text = sheets ? workbookText(sheets) : documentText(buf, file.name);
    if (!text) return NextResponse.json({ error: t("Couldn't read any text from this file. Upload the structured JD workbook (JD Summary, Role-Skill, Role-Competency) or a text-based PDF / DOCX.") }, { status: 400 });
    try {
      await assertAiStep("JD parsing");
    } catch (e) {
      if (e instanceof AiStepManualError) {
        await logAiAction({ actor: user, step: "JD parsing", action: "Manual", detail: `${file.name} not parsed — structured JD workbook required` });
        return NextResponse.json({ error: t("{message} Upload the structured JD workbook (JD Summary, Role-Skill, Role-Competency) instead.", { message: errorText(t, e) }), manual: true }, { status: 409 });
      }
      throw e;
    }
    const filePath = await save();
    await hold(filePath, { mode: "ai", parsing: true });
    const org_ = org;
    const jobId = await startJob("jd.parse", { fileName: file.name }, async (ctx) => {
      await ctx.setProgress(10);
      const parsed = await parseJobDescriptions(text, { vision: org_.vision, goals: org_.goals, priorities: org_.priorities }).catch(async (e) => {
        await prisma.importBatch.update({ where: { organisationId_source: { organisationId: org_.id, source: "jd" } }, data: { statsJson: JSON.stringify({ mode: "ai", error: e instanceof Error ? e.message : "AI parsing failed" }) } });
        throw e;
      });
      await ctx.setProgress(85);
      const tables = toJdTables(parsed);
      const stats = jdStats(tables);
      await prisma.importBatch.update({
        where: { organisationId_source: { organisationId: org_.id, source: "jd" } },
        data: { statsJson: JSON.stringify({ tables, stats, mode: "ai", aiFlags: parsed.flags }) },
      });
      await logActivity({ actor: user, category: "Data Import", action: `AI-parsed ${SOURCE_LABEL.jd} (${file.name} — ${jdParsedLine(stats)}) for review`, entityType: "ImportBatch", entityId: org_.id });
      return { stats, summary: jdParsedLine(stats) };
    });
    return NextResponse.json({ ok: true, fileName: file.name, status: "in_progress", needsConfirm: true, mode: "ai", jobId });
  });
}
