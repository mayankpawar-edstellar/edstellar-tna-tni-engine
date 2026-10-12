import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { modeConfigured } from "@/lib/ai/provider";
import { stepControl } from "@/lib/ai/governance";
import { computeSurveyAnalysis } from "@/lib/analysis/survey-analysis";
import { PageHeader } from "@/components/PageHeader";
import { FGDClient, type FGDData } from "@/components/fgd/FGDClient";

export async function FGDView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org || !org.setupComplete) {
    return <><PageHeader title="Focus Groups" subtitle="The qualitative channel." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>Complete setup first</div></div></>;
  }

  const [groups, roster, observations, themes, analysis, skills, comps, ai] = await Promise.all([
    prisma.focusGroup.findMany({ where: { organisationId: org.id }, include: { _count: { select: { observations: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.fGParticipant.findMany({ where: { OR: [{ organisationId: org.id }, { focusGroup: { organisationId: org.id } }] }, orderBy: { name: "asc" } }),
    prisma.observation.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.theme.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    computeSurveyAnalysis(org.id),
    prisma.skill.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true }, orderBy: { name: "asc" } }),
    prisma.competency.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true }, orderBy: { name: "asc" } }),
    stepControl("Focus-group synthesis"),
  ]);

  // Natural group order (Group 2 before Group 10).
  const num = (n: string) => +(n.match(/\d+/)?.[0] ?? 0);
  groups.sort((a, b) => num(a.name) - num(b.name) || a.name.localeCompare(b.name));

  const aiReason = ai.control === "Manual"
    ? (ai.mode === "No-AI" ? "AI is disabled (No-AI mode) — capture observations and add themes manually." : "Focus-group synthesis is set to Manual on the AI & Deployment page — capture observations and add themes manually.")
    : !modeConfigured(ai.mode) ? `No model endpoint is configured for ${ai.mode} mode — the manual path still works.` : null;

  const data: FGDData = {
    ai: { available: !aiReason, reason: aiReason, control: ai.control },
    canManage: can(user.role, "fgd.manage", "E"),
    orgName: org.name,
    cycleName: org.cycleName ?? "skills",
    participantFile: org.fgdParticipantFile,
    groupsSaved: !!org.fgdGroupsSavedAt,
    probeFindings: analysis.probe.map((p) => `${p.name} — gap ${p.gap} (${p.criticality})`),
    canonicalItems: [...skills.map((s) => s.name), ...comps.map((c) => c.name)],
    roster: roster.map((p) => ({ id: p.id, name: p.name, department: p.department, jobLevel: p.jobLevel, role: p.role, focusGroupId: p.focusGroupId })),
    groups: groups.map((g) => ({
      id: g.id, name: g.name, facilitatorName: g.facilitatorName, coFacilitatorName: g.coFacilitatorName, location: g.location,
      date: g.scheduledAt ? g.scheduledAt.toISOString().slice(0, 10) : "", time: g.scheduledTime ?? "",
      status: g.status, invited: g.status === "invited" || !!g.invitedAt, observationCount: g._count.observations,
    })),
    observations: observations.map((o) => ({ id: o.id, focusGroupId: o.focusGroupId, linkedItemName: o.linkedItemName, linkedItemType: o.linkedItemType, direction: o.direction, rootCause: o.rootCause, severity: o.severity, note: o.note, source: o.source })),
    themes: themes.map((t) => ({
      id: t.id, name: t.name, focusGroupId: t.focusGroupId, linkedItemType: t.linkedItemType, linkedItemName: t.linkedItemName,
      domain: t.domain, direction: t.direction, severity: t.severity, rootCause: t.rootCause,
      evidence: t.evidenceJson ? (JSON.parse(t.evidenceJson) as string[]) : [], affected: t.affected,
      surveyFinding: t.surveyFinding, surveyRelation: t.surveyRelation, status: t.status,
    })),
  };

  return <FGDClient data={data} />;
}
