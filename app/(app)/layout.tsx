import { requireUser } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { navForRole, ROLE_META, STAGE_TEXT } from "@/lib/constants";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";
import { GuidePanel, StepBar } from "@/components/GuidePanel";
import type { GuideStage } from "@/lib/guide";
import { getReadiness, pipelineStages, viewGate } from "@/lib/readiness";
import { StaffBar } from "@/components/edstellar/StaffBar";

// Authenticated app shell — guided workspace: icon rail + topbar/step bar/content + guide panel.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const org = await getActiveOrg();
  const r = await getReadiness();
  // Pipeline stage status (BRD v2.1 §10.3): Done / In progress / To do per golden-path menu item,
  // from each stage's artifact state; "Unlocked — under revision" when a locked artifact reopened.
  const all = pipelineStages(r);
  const stages = new Map(all.map((s) => [s.id, s]));
  const nav = navForRole(user.role).map((g) => ({
    ...g,
    items: g.items.map((i) => {
      const s = stages.get(i.id);
      if (!s) return i;
      const g = viewGate(i.id, all);
      const note = s.revision ? "Unlocked — under revision"
        : g.revision ? `${STAGE_TEXT[s.state]} · ${g.revision.label} unlocked — under revision`
        : g.blockedBy ? `${STAGE_TEXT[s.state]} · read-only until ${g.blockedBy.label} passes its gate`
        : STAGE_TEXT[s.state];
      return { ...i, stage: s.state, stageNote: note };
    }),
  }));

  // Guided workspace: the stages this user can open drive the step bar and checklist
  // (admin pipeline only — portal users get their own menu in the panel instead).
  const views = new Set(nav.flatMap((g) => g.items.map((i) => i.id)));
  const guide: GuideStage[] = all
    .filter((s) => views.has(s.id === "survey_analysis" ? "survey" : s.id))
    .map((s) => ({ id: s.id, label: s.label, state: s.state, revision: !!s.revision }));

  const orgInfo = org
    ? { name: org.name, cycle: org.cycleName ?? "—", fw: org.frameworkVersion, status: org.status }
    : null;

  return (
    <div className="app gw">
      <Sidebar
        nav={nav}
        brandName="Edstellar"
        brandSub="TNA / TNI Engine"
        portalLabel={ROLE_META[user.role].short}
      />
      <div className="main">
        <Topbar user={{ name: user.name, role: user.role, roleLabel: ROLE_META[user.role].label }} org={orgInfo} nav={nav} />
        {user.isPlatformStaff && <StaffBar orgName={orgInfo?.name ?? "this organisation"} />}
        <div className="scroll" id="scroll">
          <StepBar stages={guide} cycle={orgInfo?.cycle ?? null} />
          {children}
        </div>
      </div>
      <GuidePanel stages={guide} nav={nav} user={{ roleLabel: ROLE_META[user.role].label }} />
    </div>
  );
}
