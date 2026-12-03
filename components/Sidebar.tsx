"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/Icon";
import { STAGE_TEXT, type NavGroup, type NavItem } from "@/lib/constants";
import { useT } from "@/components/i18n/I18nProvider";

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
  const t = useT();
  const active = pathname.replace(/^\//, "").split("/")[0];

  return (
    <aside className="gw-rail">
      <div className="gw-rail-in">
        <div className="brand">
          <div className="mark">E</div>
          <div className="gw-txt">
            <div className="name">{brandName}</div>
            <div className="sub">{brandSub} · {t(portalLabel)}</div>
          </div>
        </div>
        <nav className="nav">
          {nav.map((g) => (
            <div key={g.grp} className="gw-navgrp">
              <div className="grp"><span className="gw-txt">{t(g.grp)}</span></div>
              {g.items.map((it) => {
                const st = it.stage ? (revising(it) ? "rev" : it.stage) : null;
                return (
                  <Link
                    key={it.id}
                    href={`/${it.id}`}
                    className={`item${active === it.id ? " active" : ""}`}
                    title={it.locked ? `${t(it.label)} — ${t("Enterprise — upgrade to unlock")}` : it.stage ? `${t(it.label)} — ${it.stageNote ?? ""}` : t(it.label)}
                    style={it.locked ? { opacity: 0.6 } : undefined}
                  >
                    <span className="ic">
                      <Icon name={it.icon} size={19} />
                      {st && <span className={`gw-sdot ${st}`} aria-label={it.stageNote ? t(it.stageNote) : undefined} />}
                    </span>
                    <span className="gw-txt lbl">{t(it.label)}</span>
                    {it.locked && <span className="gw-txt gw-badge todo">🔒 {t("Enterprise")}</span>}
                    {it.stage && (
                      <span className={`gw-txt gw-badge ${st}`}>{revising(it) ? t("Revising") : t(STAGE_TEXT[it.stage])}</span>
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
