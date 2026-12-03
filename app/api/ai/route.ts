import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, ForbiddenError } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { getAiGovernance, saveAiGovernance, setPendingMode, surveyDeployed, INCIDENT_SEVERITIES, INCIDENT_TYPES } from "@/lib/ai/governance";
import { prisma } from "@/lib/db/prisma";
import { AI_CONTROLS, AI_MODES, AI_STEPS, AI_STEP_META, CONTROL_LABEL } from "@/lib/ai/steps";
import { isHrAuthority } from "@/lib/auth/rbac";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// AI governance (BRD §10.4, v2.1).
//  • Programme Admin (ai.configure F): set the deployment mode, or one step's default action / AI off.
//    Once the survey is deployed, a mode change becomes a REQUEST that the HR Head must approve.
//  • HR Head: approve or reject a pending mode change (otherwise view only).
// Every mode / step change is written to the Activity Log under "AI" with from → to.
const schema = z.object({
  mode: z.enum(AI_MODES).optional(),
  step: z.enum(AI_STEPS).optional(),
  control: z.enum(AI_CONTROLS).optional(),
  off: z.boolean().optional(),
  cancelPending: z.boolean().optional(),
  decision: z.enum(["approve", "reject"]).optional(),
  reason: z.string().max(500).optional(),
  // AI incident log (governance doc 07): any signed-in user may report; the AI owner resolves.
  incident: z.object({
    title: z.string().trim().min(3).max(160),
    type: z.enum(INCIDENT_TYPES),
    severity: z.enum(INCIDENT_SEVERITIES),
    step: z.enum(AI_STEPS).nullable().optional(),
    description: z.string().trim().min(10).max(4000),
  }).optional(),
  resolveIncident: z.object({ id: z.string().min(1), resolution: z.string().trim().min(5).max(2000) }).optional(),
});

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const d = schema.parse(await req.json());
    const gov = await getAiGovernance();

    // --- AI incident: report (anyone signed in) ---
    if (d.incident) {
      const i = d.incident;
      const row = await prisma.activityLog.create({
        data: {
          actorId: user.id, actorName: user.name, actorRole: user.role, category: "AI",
          action: `AI incident reported (${i.severity}): ${i.title}`, entityType: "AiIncident", entityId: org.id,
          afterJson: JSON.stringify({ title: i.title, type: i.type, severity: i.severity, step: i.step ?? null, description: i.description, status: "Open" }),
        },
      });
      if (i.severity === "High" || i.severity === "Critical") {
        await notify({ event: "ai.incident", title: `AI incident (${i.severity}): ${i.title}`, body: i.description.slice(0, 300), recipientRoles: ["SUPER_ADMIN", "ADMIN", "PROGRAM_ADMIN", "HR_HEAD"], link: "ai" });
      }
      return NextResponse.json({ ok: true, id: row.id });
    }

    // --- AI incident: resolve (AI owner — Programme Admin / org owners / HR Head) ---
    if (d.resolveIncident) {
      if (!isHrAuthority(user.role)) assertCan(user, "ai.configure", "F");
      const inc = await prisma.activityLog.findFirst({ where: { id: d.resolveIncident.id, category: "AI", entityType: "AiIncident" } });
      if (!inc) return NextResponse.json({ error: t("Unknown incident.") }, { status: 404 });
      const done = await prisma.activityLog.findFirst({ where: { entityType: "AiIncidentResolution", entityId: inc.id } });
      if (done) return NextResponse.json({ error: t("This incident is already resolved.") }, { status: 409 });
      await logActivity({ actor: user, category: "AI", action: `AI incident resolved: ${inc.action.replace(/^AI incident reported \([^)]*\): /, "")}`, entityType: "AiIncidentResolution", entityId: inc.id, after: { resolution: d.resolveIncident.resolution, status: "Resolved" } });
      return NextResponse.json({ ok: true });
    }

    // --- HR Head decision on a pending mode change ---
    if (d.decision) {
      if (!isHrAuthority(user.role)) throw new ForbiddenError(tx("Only the HR Head approves an AI mode change after the survey is deployed."));
      if (!gov.pending) return NextResponse.json({ error: t("There is no pending AI mode change.") }, { status: 409 });
      const { mode: requested, by } = gov.pending;
      if (d.decision === "approve") {
        await saveAiGovernance(org.id, requested, gov.steps, true);
        await logActivity({ actor: user, category: "AI", action: `Approved AI deployment mode change: ${gov.mode} → ${requested} (requested by ${by})`, entityType: "Organisation", entityId: org.id, before: { mode: gov.mode }, after: { mode: requested }, reason: d.reason });
      } else {
        await setPendingMode(org.id, null, null);
        await logActivity({ actor: user, category: "AI", action: `Rejected AI deployment mode change to ${requested} — stays ${gov.mode} (requested by ${by})`, entityType: "Organisation", entityId: org.id, before: { mode: gov.mode, pending: requested }, after: { mode: gov.mode }, reason: d.reason });
      }
      await notify({
        event: "ai.mode.decision",
        title: d.decision === "approve" ? tx("AI mode change approved") : tx("AI mode change rejected"),
        body: d.decision === "approve" ? `Deployment mode is now ${requested}.` : `Deployment mode stays ${gov.mode}.${d.reason ? ` Reason: ${d.reason}` : ""}`,
        recipientRoles: ["PROGRAM_ADMIN"],
        link: "ai",
      });
      return NextResponse.json({ ok: true });
    }

    // --- Everything else: Programme Admin only ---
    assertCan(user, "ai.configure", "F");

    if (d.cancelPending) {
      if (!gov.pending) return NextResponse.json({ ok: true, unchanged: true });
      await setPendingMode(org.id, null, null);
      await logActivity({ actor: user, category: "AI", action: `Withdrew the AI mode change request (${gov.mode} → ${gov.pending.mode})`, entityType: "Organisation", entityId: org.id, before: { mode: gov.mode, pending: gov.pending.mode }, after: { mode: gov.mode } });
      return NextResponse.json({ ok: true });
    }

    if (d.mode && d.mode !== gov.mode) {
      if (await surveyDeployed(org.id)) {
        // After deploy the mode change needs HR Head approval — store it as pending.
        if (gov.pending?.mode === d.mode) return NextResponse.json({ ok: true, pending: true, unchanged: true });
        await setPendingMode(org.id, d.mode, user.name);
        await logActivity({ actor: user, category: "AI", action: `Requested AI deployment mode change: ${gov.mode} → ${d.mode} (awaiting HR Head approval — survey already deployed)`, entityType: "Organisation", entityId: org.id, before: { mode: gov.mode }, after: { mode: gov.mode, pending: d.mode } });
        await notify({
          event: "ai.mode.approval",
          title: tx("AI mode change awaiting your approval"),
          body: `${user.name} asked to change the AI deployment mode from ${gov.mode} to ${d.mode}. The survey is already deployed, so the change needs HR Head approval.`,
          recipientRoles: ["HR_HEAD"],
          link: "ai",
        });
        return NextResponse.json({ ok: true, pending: true });
      }
      await saveAiGovernance(org.id, d.mode, gov.steps, true);
      await logActivity({ actor: user, category: "AI", action: `Changed AI deployment mode: ${gov.mode} → ${d.mode}`, entityType: "Organisation", entityId: org.id, before: { mode: gov.mode }, after: { mode: d.mode } });
      return NextResponse.json({ ok: true, mode: d.mode });
    }

    if (d.step) {
      if (gov.mode === "No-AI") return NextResponse.json({ error: t("No-AI mode — every step is globally off; per-step settings are hidden.") }, { status: 409 });
      const s = gov.steps[d.step];
      const name = AI_STEP_META[d.step].label;
      const changes: { action: string; before: unknown; after: unknown }[] = [];
      if (d.control && d.control !== s.control) {
        changes.push({ action: `"${name}" default action: ${CONTROL_LABEL[s.control]} → ${CONTROL_LABEL[d.control]}`, before: { step: d.step, control: CONTROL_LABEL[s.control] }, after: { step: d.step, control: CONTROL_LABEL[d.control] } });
        s.control = d.control;
      }
      if (typeof d.off === "boolean" && d.off !== s.off) {
        changes.push({ action: `"${name}" ${d.off ? "AI switched off (manual path)" : "AI switched back on"}`, before: { step: d.step, ai: s.off ? "off" : "on" }, after: { step: d.step, ai: d.off ? "off" : "on" } });
        s.off = d.off;
      }
      if (!changes.length) return NextResponse.json({ ok: true, unchanged: true });
      await saveAiGovernance(org.id, gov.mode, gov.steps);
      for (const c of changes) await logActivity({ actor: user, category: "AI", action: c.action, entityType: "AiStep", entityId: org.id, before: c.before, after: c.after });
      return NextResponse.json({ ok: true, steps: gov.steps });
    }

    return NextResponse.json({ ok: true, unchanged: true });
  });
}
