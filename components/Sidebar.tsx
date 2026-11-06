"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/Icon";
import { STAGE_TEXT, type NavGroup, type NavItem } from "@/lib/constants";

const revising = (it: NavItem) => it.stageNote === "Unlocked — under revision";

// Guided workspace: a slim icon rail that expands over the content on hover / keyboard focus.
// Pipeline stage status (BRD v2.1 §10.3) shows as a dot on the icon and a label when expanded.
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
    <aside className="gw-rail">
      <div className="gw-rail-in">
        <div className="brand">
          <div className="mark">E</div>
          <div className="gw-txt">
            <div className="name">{brandName}</div>
            <div className="sub">{brandSub} · {portalLabel}</div>
          </div>
        </div>
        <nav className="nav">
          {nav.map((g) => (
            <div key={g.grp} className="gw-navgrp">
              <div className="grp"><span className="gw-txt">{g.grp}</span></div>
              {g.items.map((it) => {
                const st = it.stage ? (revising(it) ? "rev" : it.stage) : null;
                return (
                  <Link
                    key={it.id}
                    href={`/${it.id}`}
                    className={`item${active === it.id ? " active" : ""}`}
                    title={it.stage ? `${it.label} — ${it.stageNote ?? ""}` : it.label}
                  >
                    <span className="ic">
                      <Icon name={it.icon} size={19} />
                      {st && <span className={`gw-sdot ${st}`} aria-label={it.stageNote} />}
                    </span>
                    <span className="gw-txt lbl">{it.label}</span>
                    {it.stage && (
                      <span className={`gw-txt gw-badge ${st}`}>{revising(it) ? "Revising" : STAGE_TEXT[it.stage]}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>
    </aside>
  );
}
