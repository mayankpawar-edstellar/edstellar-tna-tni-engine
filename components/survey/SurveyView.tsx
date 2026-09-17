import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { roleQuestionSummary, getRoleInstrument, Q_PER_COMP } from "@/lib/survey/instrument";
import { computeSurveyAnalysis } from "@/lib/analysis/survey-analysis";
import { PROFICIENCY_SCALE } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";
import { SurveyClient, type SurveyData } from "@/components/survey/SurveyClient";

export async function SurveyView() {
  const user = await requireUser();
  const org = await getActiveOrg();

  if (!org || !org.setupComplete) {
    return (
      <>
        <PageHeader title="Survey" subtitle="Auto-built from the locked framework." />
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>Complete setup first</div></div>
      </>
    );
  }

  const locked = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true, status: "locked" } });
  if (!locked) {
    return (
      <>
        <PageHeader title="Survey" subtitle="Auto-built from the locked framework: each person is asked only about the skills mapped to their role." />
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>Lock the framework first</div>
          <div>A survey cannot be built until the framework is validated and locked (BRD §11.5).</div>
          <Link href="/framework" className="btn" style={{ marginTop: 10, textDecoration: "none" }}><Icon name="layers" size={15} style={{ verticalAlign: -3, marginRight: 6 }} /> Go to Framework</Link>
        </div>
      </>
    );
  }

  const [survey, roleSummary, empCount, consented, roles] = await Promise.all([
    prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    roleQuestionSummary(org.id),
    prisma.employee.count({ where: { organisationId: org.id, active: true } }),
    prisma.employee.count({ where: { organisationId: org.id, active: true, consent: true } }),
    prisma.role.findMany({ where: { organisationId: org.id }, select: { title: true } }),
  ]);

  // Preview instrument for the first role.
  const previewRole = roles[0]?.title ?? "";
  const previewInst = previewRole ? await getRoleInstrument(org.id, previewRole) : null;

  // First-cut findings (only meaningful once the survey is live and has responses).
  const analysis = survey && survey.status !== "draft" ? await computeSurveyAnalysis(org.id) : null;

  const data: SurveyData = {
    analysis,
    frameworkVersion: locked.version,
    status: (survey?.status as SurveyData["status"]) ?? "none",
    selfEnabled: survey?.selfEnabled ?? true,
    managerEnabled: survey?.managerEnabled ?? true,
    canConfigure: can(user.role, "survey.configure", "F"),
    roleSummary,
    empCount, consented,
    scale: PROFICIENCY_SCALE,
    qPerComp: Q_PER_COMP,
    roleTitles: roles.map((r) => r.title),
    preview: previewInst ? {
      role: previewInst.roleTitle,
      total: previewInst.skills.length + previewInst.competencies.length * Q_PER_COMP,
      skills: previewInst.skills.map((s) => ({ name: s.name, requiredLevel: s.requiredLevel })),
      competencies: previewInst.competencies.map((c) => ({ name: c.name, statements: c.statements })),
    } : null,
  };

  return <SurveyClient data={data} />;
}
