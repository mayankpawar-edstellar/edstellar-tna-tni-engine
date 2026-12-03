import { getOrgSettings } from "@/lib/settings";
import { cycleFlow } from "@/lib/rules";
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getAllRoleInstruments, DEFAULT_SHAPE } from "@/lib/survey/instrument";
import { computeSurveyAnalysis } from "@/lib/analysis/survey-analysis";
import { currentSurvey, daysRemaining, inScopeEmployees } from "@/lib/survey/cycle";
import { maybeRunScheduledReminders } from "@/lib/jobs/reminders";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";
import { SurveyClient, type SurveyData } from "@/components/survey/SurveyClient";
import { getT, getIntlTag } from "@/lib/i18n/server";

export async function SurveyView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();
  const tag = await getIntlTag();

  if (!org || !org.setupComplete) {
    return (
      <>
        <PageHeader title={t("Survey")} subtitle={t("Auto-built from the locked framework.")} />
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("Complete setup first")}</div></div>
      </>
    );
  }

  const locked = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true, status: "locked" } });
  if (!locked) {
    return (
      <>
        <PageHeader title={t("Survey")} subtitle={t("Auto-built from the locked framework: each person is asked only about the skills mapped to their role.")} />
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("Lock the framework first")}</div>
          <div>{t("A survey cannot be built until the framework is validated and locked (BRD §11.5).")}</div>
          <Link href="/framework" className="btn" style={{ marginTop: 10, textDecoration: "none" }}><Icon name="layers" size={15} style={{ verticalAlign: -3, marginRight: 6 }} /> {t("Go to Framework")}</Link>
        </div>
      </>
    );
  }

  // Reading the survey applies the auto-close and runs a scheduled reminder pass when one is due.
  const synced = await currentSurvey(org.id);
  if (synced) await maybeRunScheduledReminders(synced);
  const survey = synced ? await prisma.survey.findUnique({ where: { id: synced.id } }) : null;
  const shape = survey ? { qPerSkill: survey.qPerSkill, qPerComp: survey.qPerComp } : DEFAULT_SHAPE;
  const [instruments, empCount, inScope] = await Promise.all([
    getAllRoleInstruments(org.id, shape),
    prisma.employee.count({ where: { organisationId: org.id, active: true } }),
    inScopeEmployees(org.id),
  ]);
  const managerCount = new Set(inScope.map((e) => e.managerId).filter(Boolean)).size;
  // Same format as fmtDate() in lib/survey/cycle, in the viewer's language.
  const fmtLong = (d: Date) => d.toLocaleDateString(tag, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const ymd = (d: Date | null | undefined) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : null);

  // First-cut findings (only meaningful once the survey is live and has responses).
  const analysis = survey && survey.status !== "draft" ? await computeSurveyAnalysis(org.id, t) : null;

  const data: SurveyData = {
    analysis,
    frameworkVersion: locked.version,
    status: (survey?.status as SurveyData["status"]) ?? "none",
    canConfigure: can(user.role, "survey.configure", "F"),
    canLock: can(user.role, "survey.lock", "A"),
    canAgenda: can(user.role, "survey.configure", "E"),
    focusGroups: cycleFlow(await getOrgSettings(org.id)).focusGroups,
    qPerSkill: shape.qPerSkill,
    qPerComp: shape.qPerComp,
    generated: !!survey?.generatedAt,
    instrumentLocked: !!survey?.instrumentLocked,
    lockedByName: survey?.lockedByName ?? null,
    lockedAt: survey?.lockedAt ? survey.lockedAt.toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric" }) : null,
    opensAt: survey?.opensAt ? fmtLong(survey.opensAt) : null,
    closesAt: survey?.closesAt ? fmtLong(survey.closesAt) : null,
    opensAtIso: ymd(survey?.opensAt),
    closesAtIso: ymd(survey?.closesAt),
    daysRemaining: daysRemaining(survey?.closesAt ?? null),
    selfEnabled: survey?.selfEnabled ?? true,
    managerEnabled: survey?.managerEnabled ?? true,
    reminderEveryDays: survey?.reminderEveryDays ?? 3,
    lastReminderAt: survey?.lastReminderAt?.toISOString() ?? null,
    empCount, consented: inScope.length, managerCount,
    roles: instruments.map((inst) => ({
      title: inst.roleTitle,
      type: inst.roleType,
      skills: inst.skills.map((s) => ({ name: s.name, requiredLevel: s.requiredLevel })),
      competencies: inst.competencies.map((c) => ({ name: c.name, requiredLevel: c.requiredLevel, statements: c.statements })),
    })),
  };

  return <SurveyClient data={data} />;
}
