"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { STAGE_TEXT, type NavGroup } from "@/lib/constants";
import { DEFAULT_TIP, VIEW_TIPS, stageHref, type GuideStage } from "@/lib/guide";
import { useT } from "@/components/i18n/I18nProvider";

const viewOf = (p: string) => p.replace(/^\//, "").split("/")[0];
const viewMatches = (view: string, s: GuideStage) => stageHref(s.id) === "/" + view;

/** Guided workspace step bar — "Step N of M · Stage" with cycle progress, above every screen. */
export function StepBar({ stages, cycle }: { stages: GuideStage[]; cycle: string | null }) {
  const view = viewOf(usePathname());
  const t = useT();
  if (!stages.length) return null;
  const done = stages.filter((s) => s.state === "done").length;
  const idx = stages.findIndex((s) => s.id !== "survey_analysis" && viewMatches(view, s));
  const cur = idx >= 0 ? stages[idx] : null;
  return (
    <div className="gw-step">
      <span className="num">
        {cur ? <>{t("Step {n} of {total}", { n: idx + 1, total: stages.length })} · {t(cur.label)}</> : <>{cycle ?? t("Cycle")} · {t("{done} of {total} stages done", { done, total: stages.length })}</>}
      </span>
      <div className="gw-pbar"><i style={{ width: `${(done / stages.length) * 100}%` }} /></div>
      {cur && <span className={`gw-badge ${cur.revision ? "rev" : cur.state}`}>{cur.revision ? t("Revising") : t(STAGE_TEXT[cur.state])}</span>}
    </div>
  );
}

/** Guided workspace right panel — cycle checklist, the next step, and a tip for this screen. */
export function GuidePanel({ stages, nav, user }: { stages: GuideStage[]; nav: NavGroup[]; user: { roleLabel: string } }) {
  const view = viewOf(usePathname());
  const t = useT();
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { setHidden(localStorage.getItem("guideHidden") === "1"); } catch { /* storage blocked */ } }, []);
  const toggle = (h: boolean) => { setHidden(h); try { localStorage.setItem("guideHidden", h ? "1" : "0"); } catch { /* storage blocked */ } };

  if (hidden) {
    return (
      <button className="gw-open" onClick={() => toggle(false)} title={t("Show cycle checklist")}>
        <Icon name="list" size={16} /> {t("Checklist")}
      </button>
    );
  }

  const done = stages.filter((s) => s.state === "done").length;
  // Optional stages never block the path, so they are never "up next" while a required stage is open.
  const next = stages.find((s) => s.state !== "done" && !s.optional) ?? stages.find((s) => s.state !== "done");
  const after = next ? stages.slice(stages.indexOf(next) + 1).find((s) => !s.optional) : undefined;
  const onNext = next && viewMatches(view, next);
  const items = nav.flatMap((g) => g.items);

  return (
    <aside className="gw-guide">
      <div className="gw-who">
        <div><b>{t("Cycle guide")}</b><small>{t("{role} view", { role: t(user.roleLabel) })}</small></div>
        <button className="iconbtn" title={t("Hide panel")} aria-label={t("Hide panel")} onClick={() => toggle(true)}><Icon name="chevron" size={15} /></button>
      </div>

      {next && (
        <div className="gw-next">
          <div className="k">{onNext ? t("You're on it") : t("Up next")}</div>
          <b>{t(next.label)}</b>
          <p>{onNext && next.optional ? t("Optional stage: it doesn't block any other stage.") : onNext ? (after ? t("Finish this stage to unlock {stage}.", { stage: t(after.label) }) : t("This is the final stage of the cycle.")) : t("{status} — pick up where the cycle left off.", { status: t(STAGE_TEXT[next.state]) })}</p>
          {!onNext && <Link className="btn" href={stageHref(next.id)}>{t("Continue")} <Icon name="chevron" size={14} /></Link>}
        </div>
      )}

      {stages.length > 0 ? (
        <>
          <h4>{t("Cycle checklist")} <span>{done}/{stages.length}</span></h4>
          <div className="gw-todo">
            {stages.map((s, i) => {
              const cls = s.revision ? "rev" : s.state === "done" ? "d" : s === next ? "c" : s.state === "now" ? "n" : "";
              const here = s.id !== "survey_analysis" && viewMatches(view, s);
              return (
                <Link key={s.id} href={stageHref(s.id)} className={`${cls}${here ? " here" : ""}`}>
                  <i>{s.state === "done" && !s.revision ? <Icon name="check" size={12} /> : i + 1}</i>
                  <span>{t(s.label)}</span>
                </Link>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <h4>{t("Your space")}</h4>
          <div className="gw-todo">
            {items.map((it, i) => (
              <Link key={it.id} href={`/${it.id}`} className={view === it.id ? "c here" : ""}>
                <i>{i + 1}</i><span>{t(it.label)}</span>
              </Link>
            ))}
          </div>
        </>
      )}

      <div className="gw-tip"><b>{t("Tip")}</b>{t(VIEW_TIPS[view] ?? DEFAULT_TIP)}</div>
    </aside>
  );
}
