"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { STAGE_TEXT, type NavGroup } from "@/lib/constants";
import { DEFAULT_TIP, VIEW_TIPS, stageHref, type GuideStage } from "@/lib/guide";

const viewOf = (p: string) => p.replace(/^\//, "").split("/")[0];
const viewMatches = (view: string, s: GuideStage) => stageHref(s.id) === "/" + view;

/** Guided workspace step bar — "Step N of M · Stage" with cycle progress, above every screen. */
export function StepBar({ stages, cycle }: { stages: GuideStage[]; cycle: string | null }) {
  const view = viewOf(usePathname());
  if (!stages.length) return null;
  const done = stages.filter((s) => s.state === "done").length;
  const idx = stages.findIndex((s) => s.id !== "survey_analysis" && viewMatches(view, s));
  const cur = idx >= 0 ? stages[idx] : null;
  return (
    <div className="gw-step">
      <span className="num">
        {cur ? <>Step {idx + 1} of {stages.length} · {cur.label}</> : <>{cycle ?? "Cycle"} · {done} of {stages.length} stages done</>}
      </span>
      <div className="gw-pbar"><i style={{ width: `${(done / stages.length) * 100}%` }} /></div>
      {cur && <span className={`gw-badge ${cur.revision ? "rev" : cur.state}`}>{cur.revision ? "Revising" : STAGE_TEXT[cur.state]}</span>}
    </div>
  );
}

/** Guided workspace right panel — cycle checklist, the next step, and a tip for this screen. */
export function GuidePanel({ stages, nav, user }: { stages: GuideStage[]; nav: NavGroup[]; user: { roleLabel: string } }) {
  const view = viewOf(usePathname());
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { setHidden(localStorage.getItem("guideHidden") === "1"); } catch { /* storage blocked */ } }, []);
  const toggle = (h: boolean) => { setHidden(h); try { localStorage.setItem("guideHidden", h ? "1" : "0"); } catch { /* storage blocked */ } };

  if (hidden) {
    return (
      <button className="gw-open" onClick={() => toggle(false)} title="Show cycle checklist">
        <Icon name="list" size={16} /> Checklist
      </button>
    );
  }

  const done = stages.filter((s) => s.state === "done").length;
  const next = stages.find((s) => s.state !== "done");
  const after = next ? stages[stages.indexOf(next) + 1] : undefined;
  const onNext = next && viewMatches(view, next);
  const items = nav.flatMap((g) => g.items);

  return (
    <aside className="gw-guide">
      <div className="gw-who">
        <div><b>Cycle guide</b><small>{user.roleLabel} view</small></div>
        <button className="iconbtn" title="Hide panel" aria-label="Hide panel" onClick={() => toggle(true)}><Icon name="chevron" size={15} /></button>
      </div>

      {next && (
        <div className="gw-next">
          <div className="k">{onNext ? "You're on it" : "Up next"}</div>
          <b>{next.label}</b>
          <p>{onNext ? (after ? `Finish this stage to unlock ${after.label}.` : "This is the final stage of the cycle.") : `${STAGE_TEXT[next.state]} — pick up where the cycle left off.`}</p>
          {!onNext && <Link className="btn" href={stageHref(next.id)}>Continue <Icon name="chevron" size={14} /></Link>}
        </div>
      )}

      {stages.length > 0 ? (
        <>
          <h4>Cycle checklist <span>{done}/{stages.length}</span></h4>
          <div className="gw-todo">
            {stages.map((s, i) => {
              const cls = s.revision ? "rev" : s.state === "done" ? "d" : s === next ? "c" : s.state === "now" ? "n" : "";
              const here = s.id !== "survey_analysis" && viewMatches(view, s);
              return (
                <Link key={s.id} href={stageHref(s.id)} className={`${cls}${here ? " here" : ""}`}>
                  <i>{s.state === "done" && !s.revision ? <Icon name="check" size={12} /> : i + 1}</i>
                  <span>{s.label}</span>
                </Link>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <h4>Your space</h4>
          <div className="gw-todo">
            {items.map((it, i) => (
              <Link key={it.id} href={`/${it.id}`} className={view === it.id ? "c here" : ""}>
                <i>{i + 1}</i><span>{it.label}</span>
              </Link>
            ))}
          </div>
        </>
      )}

      <div className="gw-tip"><b>Tip</b>{VIEW_TIPS[view] ?? DEFAULT_TIP}</div>
    </aside>
  );
}
