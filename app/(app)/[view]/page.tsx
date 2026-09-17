import { notFound, redirect } from "next/navigation";
import { requireUser, portalFor } from "@/lib/auth/session";
import { navForPortal, homeForPortal } from "@/lib/constants";
import { MODULE_META } from "@/lib/modules";
import { ModulePlaceholder } from "@/components/ModulePlaceholder";
import { SetupView } from "@/components/setup/SetupView";
import { ImportView } from "@/components/import/ImportView";
import { FrameworkView } from "@/components/framework/FrameworkView";
import { SurveyView } from "@/components/survey/SurveyView";
import { EmployeeSurveyView } from "@/components/survey/EmployeeSurveyView";
import { ManagerAssessView } from "@/components/survey/ManagerAssessView";
import { FGDView } from "@/components/fgd/FGDView";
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
import { MeGapsView, MePlanView, MePathView, MgrHomeView, MgrGapsView, MgrPlansView, MgrPathsView } from "@/components/portal/PortalViews";

// Views with a real module component built. Others fall back to a placeholder.
const IMPLEMENTED: Record<string, () => Promise<React.ReactNode> | React.ReactNode> = {
  setup: () => <SetupView />,
  import: () => <ImportView />,
  framework: () => <FrameworkView />,
  survey: () => <SurveyView />,
  me_survey: () => <EmployeeSurveyView />,
  mgr_assess: () => <ManagerAssessView />,
  fgd: () => <FGDView />,
  gaps: () => <GapView />,
  consolidation: () => <ConsolidationView />,
  tna: () => <TnaView />,
  tni: () => <TniView />,
  idp: () => <IdpView />,
  paths: () => <PathsView />,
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
  // Manager / Dept Head portal
  mgr_home: () => <MgrHomeView />,
  mgr_gaps: () => <MgrGapsView />,
  mgr_plans: () => <MgrPlansView />,
  mgr_paths: () => <MgrPathsView />,
};

// Central module router. Validates the view belongs to the signed-in user's portal, then
// renders the module. Phase 0 renders placeholders; later phases swap in real components here.
export default async function ViewPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  const user = await requireUser();
  const portal = portalFor(user);

  // A view is only reachable if it's in this portal's nav (defence-in-depth alongside RBAC).
  const nav = navForPortal(portal);
  const allowed = new Set(nav.flatMap((g) => g.items.map((i) => i.id)));
  if (!allowed.has(view)) {
    // Not in this portal — send to the portal home rather than exposing another portal's route.
    if (MODULE_META[view]) redirect("/" + homeForPortal(portal));
    notFound();
  }

  const meta = MODULE_META[view];
  if (!meta) notFound();

  const impl = IMPLEMENTED[view];
  if (impl) return <>{await impl()}</>;

  // Not yet built in the current phase — placeholder.
  return <ModulePlaceholder meta={meta} />;
}
