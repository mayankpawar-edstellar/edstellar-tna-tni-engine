import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { isConfigured } from "@/lib/ai/provider";
import { computeSurveyAnalysis } from "@/lib/analysis/survey-analysis";
import { PageHeader } from "@/components/PageHeader";
import { FGDClient, type FGDData } from "@/components/fgd/FGDClient";

export async function FGDView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org || !org.setupComplete) {
    return <><PageHeader title="Focus Groups" subtitle="The qualitative channel." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>Complete setup first</div></div></>;
  }

  const [groups, observations, themes, analysis, skills, comps, empCount] = await Promise.all([
    prisma.focusGroup.findMany({ where: { organisationId: org.id }, include: { participants: true, _count: { select: { observations: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.observation.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.theme.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    computeSurveyAnalysis(org.id),
    prisma.skill.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true }, orderBy: { name: "asc" } }),
    prisma.competency.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true }, orderBy: { name: "asc" } }),
    prisma.employee.count({ where: { organisationId: org.id, active: true } }),
  ]);

  const data: FGDData = {
    aiConfigured: isConfigured(),
    canManage: can(user.role, "fgd.manage", "E"),
    employeeCount: empCount,
    probeFindings: analysis.probe.map((p) => `${p.name} — gap ${p.gap} (${p.criticality})`),
    canonicalItems: [...skills.map((s) => s.name), ...comps.map((c) => c.name)],
    groups: groups.map((g) => ({
      id: g.id, name: g.name, facilitatorName: g.facilitatorName, location: g.location,
      scheduledAt: g.scheduledAt ? g.scheduledAt.toISOString().slice(0, 16) : null, status: g.status,
      observationCount: g._count.observations,
      participants: g.participants.map((p) => ({ name: p.name, department: p.department, role: p.role })),
    })),
    observations: observations.map((o) => ({ id: o.id, focusGroupId: o.focusGroupId, linkedItemName: o.linkedItemName, linkedItemType: o.linkedItemType, direction: o.direction, rootCause: o.rootCause, severity: o.severity, note: o.note, source: o.source })),
    themes: themes.map((t) => ({
      id: t.id, name: t.name, linkedItemType: t.linkedItemType, linkedItemName: t.linkedItemName,
      domain: t.domain, direction: t.direction, severity: t.severity, rootCause: t.rootCause,
      evidence: t.evidenceJson ? (JSON.parse(t.evidenceJson) as string[]) : [], affected: t.affected,
      surveyFinding: t.surveyFinding, surveyRelation: t.surveyRelation, status: t.status,
    })),
  };

  return <FGDClient data={data} />;
}
