"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/Icon";
import type { NavGroup } from "@/lib/constants";

const stageDot: Record<string, string> = {
  done: "var(--pine-600)",
  now: "var(--brass)",
  todo: "#3a6d5c",
};

export function Sidebar({
  nav,
  brandName,
  brandSub,
  portalLabel,
}: {
  nav: NavGroup[];
  brandName: string;
  brandSub: string;
  portalLabel: string;
}) {
  const pathname = usePathname();
  const active = pathname.replace(/^\//, "").split("/")[0];

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="mark">E</div>
        <div>
          <div className="name">{brandName}</div>
          <div className="sub">{brandSub} · {portalLabel}</div>
        </div>
      </div>
      <nav className="nav">
        {nav.map((g) => (
          <div key={g.grp}>
            <div className="grp">{g.grp}</div>
            {g.items.map((it) => (
              <Link
                key={it.id}
                href={`/${it.id}`}
                className={`item${active === it.id ? " active" : ""}`}
              >
                <Icon name={it.icon} size={17} />
                <span>{it.label}</span>
                {it.stage && (
                  <span className="stage-dot" style={{ background: stageDot[it.stage] }} />
                )}
              </Link>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}
