import { requireUser, portalFor } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { navForPortal, ROLE_META } from "@/lib/constants";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";

// Authenticated app shell (sidebar + topbar + scroll area), shared by all portals.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const portal = portalFor(user);
  const org = await getActiveOrg();
  const nav = navForPortal(portal);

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
