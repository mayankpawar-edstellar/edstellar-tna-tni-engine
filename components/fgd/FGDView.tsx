import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { modeConfigured } from "@/lib/ai/provider";
import { stepControl } from "@/lib/ai/governance";
import { computeSurveyAnalysis } from "@/lib/analysis/survey-analysis";
import { getOrgSettings } from "@/lib/settings";
import { parseAgenda, agendaFinding } from "@/lib/fgd/agenda";
import { DEFAULT_TARGET_SIZE, normRootCause, parseList, sameItem } from "@/lib/fgd/rules";
import { PageHeader } from "@/components/PageHeader";
import { FGDClient, type FGDData } from "@/components/fgd/FGDClient";
import { getT } from "@/lib/i18n/server";

export async function FGDView() {
  const t = await getT();
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org || !org.setupComplete) {
    return <><PageHeader title={t("Focus Groups")} subtitle={t("The qualitative channel.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("Complete setup first")}</div></div></>;
  }

  const canManage = can(user.role, "fgd.manage", "E");
  const [groups, roster, observations, themes, analysis, skills, comps, ai, aiExtract, settings, survey, depts, employees] = await Promise.all([
    prisma.focusGroup.findMany({ where: { organisationId: org.id }, include: { _count: { select: { observations: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.fGParticipant.findMany({ where: { OR: [{ organisationId: org.id }, { focusGroup: { organisationId: org.id } }] }, orderBy: { name: "asc" } }),
    prisma.observation.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.theme.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    computeSurveyAnalysis(org.id, t),
    prisma.skill.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true }, orderBy: { name: "asc" } }),
    prisma.competency.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true }, orderBy: { name: "asc" } }),
    stepControl("Focus-group synthesis"),
    stepControl("Focus-group note extraction"),
    getOrgSettings(org.id),
    prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" }, select: { agendaJson: true, agendaSentAt: true } }),
    prisma.employee.findMany({ where: { organisationId: org.id, department: { not: null } }, select: { department: true }, distinct: ["department"] }),
    // Employee picker source (managers only — viewers never see the add panel).
    canManage ? prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { id: true, fullName: true, department: true, jobRole: true, jobLevel: true, workEmail: true }, orderBy: { fullName: "asc" } }) : Promise.resolve([]),
  ]);

  // Natural group order (Group 2 before Group 10).
  const num = (n: string) => +(n.match(/\d+/)?.[0] ?? 0);
  groups.sort((a, b) => num(a.name) - num(b.name) || a.name.localeCompare(b.name));

  // Note extraction and synthesis are separately governed AI steps (BRD §10.4).
  const reasonFor = (st: typeof ai, step: string, manual: string) => st.control === "Manual"
    ? (st.mode === "No-AI" ? t("AI is disabled (No-AI mode) — {manual}", { manual }) : t("{step} is set to Manual on the AI & Deployment page — {manual}", { step, manual }))
    : !modeConfigured(st.mode) ? t("No model endpoint is configured for {mode} mode — the manual path still works.", { mode: t(st.mode) }) : null;
  const aiReason = reasonFor(ai, t("Focus-group synthesis"), t("add themes manually."));
  const extractReason = reasonFor(aiExtract, t("Focus-group note extraction"), t("AI extraction is unavailable; capture observations manually."));

  const agenda = parseAgenda(survey?.agendaJson);
  const departments = [...new Set([...depts.map((d) => d.department!), ...roster.map((r) => r.department).filter((d): d is string => !!d)])].sort();
  const fgdSettings = settings.fgd as typeof settings.fgd & { targetSize?: number };

  const data: FGDData = {
    ai: { available: !aiReason, reason: aiReason, control: ai.control },
    aiExtract: { available: !extractReason, reason: extractReason, control: aiExtract.control },
    canManage,
    orgName: org.name,
    cycleName: org.cycleName ?? "skills",
    participantFile: org.fgdParticipantFile,
    agenda: agenda.map((a) => ({ question: a.question, item: a.item, gap: a.gap, criticality: a.criticality, headcount: a.headcount, reason: a.reason })),
    agendaSentAt: survey?.agendaSentAt ? survey.agendaSentAt.toISOString().slice(0, 10) : null,
    probeFindings: agenda.length ? agenda.map(agendaFinding) : analysis.probe.map((p) => `${p.name} — gap ${p.gap} (${p.criticality})`),
    canonicalItems: [...skills.map((s) => s.name), ...comps.map((c) => c.name)],
    departments,
    invite: { template: settings.fgd.inviteTemplate, durationMinutes: settings.fgd.durationMinutes },
    targetSize: fgdSettings.targetSize ?? DEFAULT_TARGET_SIZE,
    employees: employees.map((e) => ({ id: e.id, name: e.fullName, department: e.department, role: e.jobRole, jobLevel: e.jobLevel, email: e.workEmail })),
    roster: roster.map((p) => ({ employeeId: p.employeeId, id: p.id, name: p.name, department: p.department, jobLevel: p.jobLevel, role: p.role, email: p.email, focusGroupId: p.focusGroupId })),
    groups: groups.map((g) => ({
      id: g.id, name: g.name, facilitatorName: g.facilitatorName, coFacilitatorName: g.coFacilitatorName, location: g.location,
      date: g.scheduledAt ? g.scheduledAt.toISOString().slice(0, 10) : "", time: g.scheduledTime ?? "",
      status: g.status === "Invited" || g.status === "Done" ? g.status : "Scheduled", invited: !!g.invitedAt || g.status === "Invited", observationCount: g._count.observations,
    })),
    observations: observations.map((o) => ({
      id: o.id, focusGroupId: o.focusGroupId, linkedItemName: o.linkedItemName, linkedItemType: o.linkedItemType, direction: o.direction,
      rootCause: normRootCause(o.rootCause), severity: o.severity, note: o.note, source: o.source,
      lockedBy: themes.find((t) => sameItem(o, t))?.name ?? null,
    })),
    themes: themes.map((t) => ({
      id: t.id, name: t.name, linkedItemType: t.linkedItemType, linkedItemName: t.linkedItemName,
      severity: t.severity, rootCause: normRootCause(t.rootCause),
      evidence: t.evidenceJson ? (JSON.parse(t.evidenceJson) as string[]) : [], affected: t.affected,
      departments: parseList(t.affectedDepartmentsJson), roles: parseList(t.affectedRolesJson), levels: parseList(t.affectedLevelsJson),
      surveyFinding: t.surveyFinding, focusGroupFinding: t.focusGroupFinding, surveyRelation: t.surveyRelation, status: t.status, reclassified: t.reclassified,
    })),
  };

  return <FGDClient data={data} />;
}
