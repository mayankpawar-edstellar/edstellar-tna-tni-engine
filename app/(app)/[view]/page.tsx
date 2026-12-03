import { notFound, redirect } from "next/navigation";
import { requireUser, portalFor } from "@/lib/auth/session";
import { viewsForRole, homeForRole, hiddenViews } from "@/lib/constants";
import { MODULE_META } from "@/lib/modules";
import { ModulePlaceholder } from "@/components/ModulePlaceholder";
import { SetupView } from "@/components/setup/SetupView";
import { ImportView } from "@/components/import/ImportView";
import { FrameworkView } from "@/components/framework/FrameworkView";
import { SurveyView } from "@/components/survey/SurveyView";
import { EmployeeSurveyView } from "@/components/survey/EmployeeSurveyView";
import { ManagerAssessView } from "@/components/survey/ManagerAssessView";
import { FGDView } from "@/components/fgd/FGDView";
import { OtherAssessmentsView } from "@/components/assessments/OtherAssessmentsView";
import { PageHeader } from "@/components/PageHeader";
import Link from "next/link";
import { GapView } from "@/components/gaps/GapView";
import { ConsolidationView } from "@/components/consolidation/ConsolidationView";
import { TnaView } from "@/components/tna/TnaView";
import { TniView } from "@/components/tni/TniView";
import { IdpView } from "@/components/idp/IdpView";
import { PathsView } from "@/components/paths/PathsView";
import { RoadmapView } from "@/components/roadmap/RoadmapView";
import { CalendarView } from "@/components/calendar/CalendarView";
import { DashboardView } from "@/components/dashboard/DashboardView";
import { ActivityView } from "@/components/activity/ActivityView";
import { AccessView } from "@/components/access/AccessView";
import { ServicesView } from "@/components/services/ServicesView";
import { AiView } from "@/components/ai/AiView";
import { AnalyticsView } from "@/components/analytics/AnalyticsView";
import { GettingStartedView } from "@/components/onboarding/GettingStartedView";
import { MeGapsView, MePlanView, MePathView, MgrHomeView, MgrGapsView, MgrPlansView, MgrPathsView } from "@/components/portal/PortalViews";
import { DhHomeView, DhAssessView, DhGapsView, DhPlansView, DhPathsView } from "@/components/portal/DhViews";
import { CalibrationView } from "@/components/calibration/CalibrationView";
import { OversightView } from "@/components/calibration/OversightView";
import { LockedView, GateShell, type GateInfo } from "@/components/common/LockedView";
import { getReadiness, GATED_VIEWS, pipelineStages, viewGate } from "@/lib/readiness";
import { getT } from "@/lib/i18n/server";
import { planInfo, TRIAL_LOCKED_VIEWS } from "@/lib/plan";
import { isFullAccess } from "@/lib/auth/rbac";
import { UpgradeView } from "@/components/plan/Upgrade";

interface ViewCtx { subject?: string }

// Views with a real module component built. Others fall back to a placeholder.
const IMPLEMENTED: Record<string, (ctx: ViewCtx) => Promise<React.ReactNode> | React.ReactNode> = {
  getting_started: () => <GettingStartedView />,
  setup: () => <SetupView />,
  import: () => <ImportView />,
  framework: () => <FrameworkView />,
  survey: () => <SurveyView />,
  me_survey: () => <EmployeeSurveyView />,
  mgr_assess: () => <ManagerAssessView />,
  fgd: () => <FGDView />,
  other_assessments: () => <OtherAssessmentsView />,
  gaps: () => <GapView />,
  consolidation: () => <ConsolidationView />,
  tna: () => <TnaView />,
  tni: () => <TniView />,
  idp: (ctx) => <IdpView initialEmployeeId={ctx.subject} />,
  paths: (ctx) => <PathsView initialEmployeeId={ctx.subject} />,
  roadmap: () => <RoadmapView />,
  calendar: () => <CalendarView />,
  dashboard: () => <DashboardView />,
  analytics: () => <AnalyticsView />,
  services: () => <ServicesView />,
  ai: () => <AiView />,
  access: () => <AccessView />,
  activity: () => <ActivityView />,
  // Employee portal
  me_gaps: () => <MeGapsView />,
  me_plan: () => <MePlanView />,
  me_path: () => <MePathView />,
  // Manager portal
  mgr_home: () => <MgrHomeView />,
  mgr_gaps: () => <MgrGapsView />,
  mgr_plans: (ctx) => <MgrPlansView emp={ctx.subject} />,
  mgr_paths: (ctx) => <MgrPathsView emp={ctx.subject} />,
  // Department Head portal (BRD §3/§6.4b, v1.9)
  dh_home: () => <DhHomeView />,
  dh_assess: () => <DhAssessView />,
  dh_calibration: (ctx) => <CalibrationView subject={ctx.subject} />,
  dh_gaps: () => <DhGapsView />,
  dh_plans: (ctx) => <DhPlansView emp={ctx.subject} />,
  dh_paths: (ctx) => <DhPathsView emp={ctx.subject} />,
  // Admin: HR calibration oversight
  calibration: () => <OversightView />,
};

// Central module router. Validates the view belongs to the signed-in user's portal, then
// renders the module. Phase 0 renders placeholders; later phases swap in real components here.
export default async function ViewPage({ params, searchParams }: { params: Promise<{ view: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { view } = await params;
  const sp = await searchParams;
  const empParam = Array.isArray(sp.emp) ? sp.emp[0] : sp.emp;
  const user = await requireUser();
  const portal = portalFor(user);

  // A view is only reachable if it's in this ROLE's menu (or a portal extra reached by in-screen
  // links) — defence-in-depth alongside RBAC (BRD v2.1 §11: each role sees only its menu items).
  const allowed = viewsForRole(user.role);
  if (!allowed.has(view)) {
    // Not for this role — send to the role's home rather than exposing another portal's route.
    if (MODULE_META[view]) redirect("/" + homeForRole(user.role));
    notFound();
  }

  const meta = MODULE_META[view];
  if (!meta) notFound();

  // Free trial: everything after Consolidation is part of the Enterprise full report.
  const plan = await planInfo();
  if (plan.plan === "trial" && TRIAL_LOCKED_VIEWS.has(view)) {
    const tt = await getT();
    return <UpgradeView title={tt(meta.title)} desc={tt(meta.subtitle)} canRequest={isFullAccess(user.role)} requestedAt={plan.upgradeRequestedAt} />;
  }

  // Empty-until-built gate (prototype v2.0): downstream screens stay blank until Setup →
  // Import (all 3 sources) → Framework build. The framework screen itself is gated only
  // until the three imports are in. (Data Import keeps its own Setup lock in ImportView.)
  const r = await getReadiness();
  const t = await getT();
  // Optional stages left out of this cycle in Organisation Setup. Rendered as a notice rather than a
  // redirect, because a role's home can be one of them (the Facilitator lands on Focus Groups).
  if (hiddenViews({ focusGroups: r.fgdEnabled, otherAssessments: r.otherEnabled }).has(view)) {
    const fgd = view === "fgd";
    return (
      <>
        <PageHeader title={t(meta.title)} subtitle={t(meta.subtitle)} />
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>{fgd ? t("Focus groups are not part of this cycle") : t("Other assessments are not part of this cycle")}</div>
          <div>{fgd
            ? t("An organisation owner chose to skip focus groups in Organisation Setup. Consolidation follows straight on from the closed survey.")
            : t("An organisation owner can add the Other Assessments step in Organisation Setup, under Cycle design.")}</div>
          {portal === "admin" && allowed.has("setup") && <Link href="/setup" className="btn ghost" style={{ marginTop: 10, textDecoration: "none" }}>{t("Open Organisation Setup")}</Link>}
        </div>
      </>
    );
  }
  if (GATED_VIEWS.has(view) || view === "framework") {
    const blocked = view === "framework" ? !r.frameworkBuilt && !r.importDone : !r.frameworkBuilt;
    if (blocked) return <LockedView title={t(meta.title)} desc={t(meta.subtitle)} r={r} canOpen={portal === "admin"} />;
  }

  const impl = IMPLEMENTED[view];
  if (!impl) return <ModulePlaceholder meta={meta} />; // not yet built — placeholder
  const body = await impl({ subject: empParam });

  // Later quality gates (BRD v2.1 §10.3): render read-only with a banner naming the blocking
  // stage, and flag "Unlocked — under revision" when an upstream locked artifact was reopened.
  const g = viewGate(view, pipelineStages(r));
  if (g.blockedBy || g.revision) {
    const gate: GateInfo = {
      blockedBy: g.blockedBy && { id: g.blockedBy.id, label: g.blockedBy.label, gateText: g.blockedBy.gateText },
      revision: g.revision && { id: g.revision.id, label: g.revision.label, reason: g.revision.revision ?? "" },
      canOpenBlocking: !!g.blockedBy && allowed.has(g.blockedBy.id === "survey_analysis" ? "survey" : g.blockedBy.id),
      canOpenRevision: !!g.revision && allowed.has(g.revision.id),
    };
    return <GateShell gate={gate}>{body}</GateShell>;
  }
  return <>{body}</>;
}
