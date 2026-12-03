import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan, ForbiddenError } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { assertAiStep, logAiAction } from "@/lib/ai/governance";
import { computeReportModel } from "@/lib/analysis/report";
import { generateTnaNarrative, type TnaNarrative } from "@/lib/ai/tna-narrative";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";
import { MANDATORY_SECTIONS, REPORT_SECTIONS, parseExcluded } from "@/components/tna/sections";
import { isHrAuthority } from "@/lib/auth/rbac";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// TNA Report actions (BRD v2.1 §8.1): generate AI narrative, save one narrative block in place,
// choose sections to include, approve & lock (HR Head), unlock & revise (HR Head, with a reason).
const BLOCKS = ["executiveOverview", "topFindings", "topRecommendations", "context", "conclusion", "assumptions", "plan30_60_90", "oneLiner"] as const;
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate") }),
  z.object({ action: z.literal("saveBlock"), block: z.enum(BLOCKS), section: z.string().optional(), value: z.unknown() }),
  z.object({ action: z.literal("setSections"), excluded: z.array(z.string()) }),
  z.object({ action: z.literal("lock") }),
  z.object({ action: z.literal("unlock"), reason: z.string() }),
]);

const str = z.string().max(6000);
const list = z.array(z.string().max(1000));

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const body = schema.parse(await req.json());
    const report = await prisma.tnaReport.findUnique({ where: { organisationId: org.id } });
    const locked = report?.status === "locked";
    const saved = (): Partial<TnaNarrative> => { try { return report?.narrativeJson ? JSON.parse(report.narrativeJson) : {}; } catch { return {}; } };
    const upsert = (data: { narrativeJson?: string; excludedSectionsJson?: string }) =>
      prisma.tnaReport.upsert({ where: { organisationId: org.id }, update: data, create: { organisationId: org.id, ...data } });
    const lockedErr = () => NextResponse.json({ error: t("The report is approved and locked. Unlock & revise to edit.") }, { status: 409 });

    if (body.action === "generate") {
      assertCan(user, "tna.run", "F");
      if (locked) return lockedErr();
      const { control } = await assertAiStep("Report narrative"); // BRD §10.4 mode + per-step control
      const m = await computeReportModel(org.id);
      const draft = await generateTnaNarrative(org.name, {
        avgGap: m.headline.avgGap, c1Gaps: m.headline.c1Gaps, itemsWithGap: m.headline.itemsWithGap, assessed: m.headline.assessed, perceptionPct: m.headline.perceptionPct,
        topNeeds: m.needs.rows.slice(0, 8).map((r) => `${r.name} (${r.criticality}, ${r.headcount} ${r.headcount === 1 ? "person" : "people"}, ${r.band} priority)`),
        domainGap: m.skillGap.domainGap.map((d) => `${d.domain} ${d.gap}`),
        triangulation: m.triangulation.rows.map((t) => `${t.verdict}: ${t.theme}`),
        nonTraining: m.nonTraining.map((n) => `${n.name} → ${n.route}`),
        netNew: m.netNew.map((n) => n.name),
      }, { vision: org.vision, goals: org.goals, priorities: org.priorities, standards: m.context.standards });
      // AI drafts its blocks; the other saved blocks (context, assumptions, one-liners) are kept.
      await upsert({ narrativeJson: JSON.stringify({ ...saved(), ...draft }) });
      await logActivity({ actor: user, category: "Report", action: "Generated TNA report narrative (AI)", entityType: "TnaReport", entityId: org.id });
      await logAiAction({ actor: user, step: "Report narrative", action: control, detail: "TNA narrative drafted", entityType: "TnaReport", entityId: org.id });
      return NextResponse.json({ ok: true });
    }

    if (body.action === "saveBlock") {
      assertCan(user, "tna.run", "E");
      if (locked) return lockedErr();
      const n = saved();
      const v = body.value;
      switch (body.block) {
        case "executiveOverview": case "context": case "conclusion": n[body.block] = str.parse(v); break;
        case "topFindings": case "topRecommendations": {
          const arr = list.parse(v).map((s) => s.trim()).filter(Boolean);
          if (arr.length > 5) return NextResponse.json({ error: t("Up to five items.") }, { status: 400 });
          n[body.block] = arr; break;
        }
        case "assumptions": n.assumptions = list.parse(v).map((s) => s.trim()).filter(Boolean); break;
        case "plan30_60_90": n.plan30_60_90 = z.object({ d30: str, d60: str, d90: str }).parse(v); break;
        case "oneLiner": {
          if (!body.section || !REPORT_SECTIONS.some((s) => s.id === body.section)) return NextResponse.json({ error: t("Unknown section.") }, { status: 400 });
          n.oneLiners = { ...(n.oneLiners ?? {}), [body.section]: z.string().max(400).parse(v) }; break;
        }
      }
      await upsert({ narrativeJson: JSON.stringify(n) });
      // A human editing the narrative is a "Modify" on the governed step (BRD §10.4 audit trail).
      await logAiAction({ actor: user, step: "Report narrative", action: "Modify", detail: `TNA narrative edited (${body.block}${body.section ? ` · ${body.section}` : ""})`, entityType: "TnaReport", entityId: org.id });
      return NextResponse.json({ ok: true });
    }

    if (body.action === "setSections") {
      assertCan(user, "tna.run", "E");
      if (locked) return lockedErr();
      const tried = body.excluded.filter((id) => MANDATORY_SECTIONS.has(id));
      if (tried.length) return NextResponse.json({ error: t("Mandatory sections cannot be excluded.") }, { status: 400 });
      const before = parseExcluded(report?.excludedSectionsJson);
      const next = parseExcluded(JSON.stringify(body.excluded));
      await upsert({ excludedSectionsJson: JSON.stringify(next) });
      await logActivity({ actor: user, category: "Report", action: `Updated TNA report sections (${REPORT_SECTIONS.length - next.length} of ${REPORT_SECTIONS.length} included)`, entityType: "TnaReport", entityId: org.id, before, after: next });
      return NextResponse.json({ ok: true, excluded: next });
    }

    // Approve & lock / Unlock & revise — HR Head only (decision 7).
    if (!isHrAuthority(user.role)) throw new ForbiddenError(body.action === "lock" ? tx("Only the HR Head can approve & lock the report.") : tx("Only the HR Head can unlock the report."));

    if (body.action === "lock") {
      if (locked) return NextResponse.json({ error: t("Report is already locked.") }, { status: 409 });
      // Freeze the narrative exactly as shown (defaults + saved blocks) and the section selection.
      const m = await computeReportModel(org.id);
      const reapproval = !!report?.approvedAt; // approved before → re-approval after an unlock
      const version = reapproval ? `v${(parseInt((report?.version || "v1").replace(/\D/g, ""), 10) || 1) + 1}` : report?.version || "v1";
      const data = {
        status: "locked", version, narrativeJson: JSON.stringify(m.narrative), excludedSectionsJson: JSON.stringify(m.excluded),
        approvedByName: `${user.name} · ${ROLE_META[user.role].label}`, approvedAt: new Date(),
      };
      await prisma.tnaReport.upsert({ where: { organisationId: org.id }, update: data, create: { organisationId: org.id, ...data } });
      await logActivity({ actor: user, category: "Report", action: `Approved & locked the TNA report ${version}`, entityType: "TnaReport", entityId: org.id, before: { status: report?.status ?? "draft", version: report?.version ?? "v1" }, after: { status: "locked", version } });
      await notify({ event: "tna.published", title: `TNA report ${version} approved & locked`, recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD"], link: "tna" });
      return NextResponse.json({ ok: true, version });
    }

    // unlock
    const reason = body.reason.trim();
    if (reason.length < 3) return NextResponse.json({ error: t("A reason is required to unlock the report.") }, { status: 400 });
    if (!locked) return NextResponse.json({ error: t("The report is not locked.") }, { status: 409 });
    await prisma.tnaReport.update({ where: { organisationId: org.id }, data: { status: "draft", unlockReason: reason } });
    await logActivity({ actor: user, category: "Report", action: `Unlocked the TNA report ${report!.version} for revision`, entityType: "TnaReport", entityId: org.id, reason, before: { status: "locked" }, after: { status: "draft" } });
    await notify({ event: "tna.unlocked", title: `TNA report ${report!.version} unlocked for revision`, body: reason, recipientRoles: ["PROGRAM_ADMIN"], link: "tna" });
    return NextResponse.json({ ok: true });
  });
}
