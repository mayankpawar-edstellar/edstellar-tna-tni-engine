"use client";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { NAV_LABELS } from "@/lib/constants";

export function Topbar({
  user,
  org,
}: {
  user: { name: string; role: string; roleLabel: string };
  org: { name: string; cycle: string; fw: string; status: string } | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const view = pathname.replace(/^\//, "").split("/")[0];
  const label = NAV_LABELS[view] ?? "—";
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="topbar">
      <div className="crumb">
        <span>{org ? org.name : "No cycle yet"}</span>
        <Icon name="chevron" size={14} />
        <b>{label}</b>
      </div>
      <div className="top-right">
        {org && (
          <span className="chip">
            <span className="d" />
            {org.cycle} · Framework {org.fw}
          </span>
        )}
        <button className="iconbtn" title="Notifications" aria-label="Notifications">
          <Icon name="bell" size={16} />
        </button>
        <div className="usermenu">
          <div className="who">
            <div className="nm">{user.name}</div>
            <div className="rl">{user.roleLabel}</div>
          </div>
          <div className="ava" title={user.name}>{initials}</div>
          <button className="iconbtn" title="Sign out" aria-label="Sign out" onClick={logout}>
            <Icon name="logout" size={16} />
          </button>
        </div>
      </div>
    </header>
  );
}
