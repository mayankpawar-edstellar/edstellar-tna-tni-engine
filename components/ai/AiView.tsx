import { prisma } from "@/lib/db/prisma";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { activeModel, modeConfigured } from "@/lib/ai/provider";
import { getAiGovernance, surveyDeployed, listIncidents } from "@/lib/ai/governance";
import { getActiveOrg } from "@/lib/org";
import { AI_MODES, AI_STEPS } from "@/lib/ai/steps";
import { AiClient, type AiData } from "@/components/ai/AiClient";
import { formatChange } from "@/components/activity/format";
import { isHrAuthority } from "@/lib/auth/rbac";
import { getIntlTag } from "@/lib/i18n/server";

// AI & Deployment (BRD §10.4, v2.1): deployment mode, per-step human-in-the-loop control and the
// AI audit trail. Loads the persisted governance and the "AI" category of the Activity Log.
export async function AiView() {
  const user = await requireUser();
  const gov = await getAiGovernance();
  const org = await getActiveOrg();
  const tag = await getIntlTag();
  const audit = await prisma.activityLog.findMany({ where: { category: "AI", NOT: { entityType: { in: ["AiIncident", "AiIncidentResolution"] } } }, orderBy: { createdAt: "desc" }, take: 40 });

  const data: AiData = {
    canEdit: can(user.role, "ai.configure", "F"),
    canApprove: isHrAuthority(user.role),
    canResolve: isHrAuthority(user.role) || can(user.role, "ai.configure", "F"),
    zdr: process.env.AI_ZDR_CONFIRMED === "true",
    incidents: await listIncidents(),
    mode: gov.mode,
    pending: gov.pending,
    deployed: org ? await surveyDeployed(org.id) : false,
    steps: gov.steps,
    endpoints: Object.fromEntries(AI_MODES.map((m) => [m, { configured: modeConfigured(m), model: m === "No-AI" ? null : activeModel(m) }])) as AiData["endpoints"],
    audit: audit.map((a) => {
      // Step actions are logged as "<step> · <Accept|Modify|Manual> — detail"; settings changes as plain text.
      const step = AI_STEPS.find((s) => a.action.startsWith(s + " · "));
      const change = formatChange(a.beforeJson, a.afterJson);
      const m = step ? a.action.slice(step.length + 3).match(/^(Accept|Modify|Manual)(?: — (.*))?$/) : null;
      return {
        id: a.id,
        step: step ?? "Configuration",
        action: m ? m[1] : "Config",
        detail: m ? m[2] ?? "" : a.action + (change && !a.action.includes("→") ? ` (${change})` : ""),
        by: a.actorName,
        when: a.createdAt.toLocaleString(tag, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }),
      };
    }),
  };
  return <AiClient data={data} />;
}
