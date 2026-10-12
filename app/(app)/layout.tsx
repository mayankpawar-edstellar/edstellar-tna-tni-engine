import { requireUser, portalFor } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { navForPortal, ROLE_META } from "@/lib/constants";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";
import { getReadiness } from "@/lib/readiness";

// Authenticated app shell (sidebar + topbar + scroll area), shared by all portals.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const portal = portalFor(user);
  const org = await getActiveOrg();
  const r = await getReadiness();
  // Live pipeline stage dots (prototype v2.0: Setup is "now" on an empty system, the rest "todo").
  const stage = (done: boolean, ready: boolean) => (done ? "done" : ready ? "now" : "todo") as "done" | "now" | "todo";
  const stages: Record<string, "done" | "now" | "todo"> = {
    setup: stage(r.setupDone, true),
    import: stage(r.importDone, r.setupDone),
    framework: stage(r.frameworkLocked, r.importDone),
    survey: stage(r.surveyStatus === "closed", r.frameworkLocked),
    fgd: stage(false, r.surveyStatus === "closed"),
  };
  const nav = navForPortal(portal).map((g) => ({ ...g, items: g.items.map((i) => (stages[i.id] ? { ...i, stage: stages[i.id] } : i)) }));

  const orgInfo = org
    ? { name: org.name, cycle: org.cycleName ?? "—", fw: org.frameworkVersion, status: org.status }
    : null;

  return (
    <div className="app">
      <Sidebar
        nav={nav}
        brandName="Edstellar"
        brandSub="TNA / TNI Engine"
        portalLabel={ROLE_META[user.role].short}
      />
      <div className="main">
        <Topbar user={{ name: user.name, role: user.role, roleLabel: ROLE_META[user.role].label }} org={orgInfo} />
        <div className="scroll" id="scroll">
          {children}
        </div>
      </div>
    </div>
  );
}
