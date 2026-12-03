"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import type { Readiness } from "@/lib/readiness";
import { useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

// Locked / empty state shown for every downstream screen until Setup → Import → Framework is
// complete (prototype v2.0 vLocked). Admins get "Open ›" links; other portals just see the wait.
export function LockedView({ title, desc, r, canOpen }: { title: string; desc: string; r: Readiness; canOpen: boolean }) {
  const t = useT();
  const impReq = [r.employeesDone, r.jdDone].filter(Boolean).length;
  const steps = [r.setupDone, r.importDone, r.frameworkBuilt].filter(Boolean).length;
  const row = (lbl: string, done: boolean, sub: string, go: string) => (
    <div key={lbl} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 15px", border: `1px solid ${done ? "var(--pine-200)" : "var(--line)"}`, borderRadius: 11, background: done ? "var(--pine-050)" : "#fff", marginBottom: 10 }}>
      <span style={{ width: 26, height: 26, borderRadius: "50%", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 13, flex: "0 0 26px", background: done ? "var(--pine)" : "#eef1ee", color: done ? "#fff" : "var(--muted-2)" }}>{done ? "✓" : ""}</span>
      <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13.5 }}>{lbl}</div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{sub}</div></div>
      {done ? <span style={{ fontSize: 11.5, color: "var(--g-ok)", fontWeight: 700 }}>{t("Done")}</span>
        : canOpen ? <Link className="btn ghost" style={{ padding: "6px 13px" }} href={`/${go}`}>{t("Open ›")}</Link> : null}
    </div>
  );
  return (
    <>
      <PageHeader title={t(title)} subtitle={t(desc)} />
      <div className="card" style={{ maxWidth: 640 }}>
        <div className="cardhead"><h3>{t("Waiting on your data")}</h3><span className={`chip ${r.frameworkBuilt ? "" : "brass"}`}>{t("{n} of 3 steps", { n: steps })}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 16px" }}>{t("Nothing is shown here yet. Complete the three setup steps and this screen — along with the skills, competencies and the skill & competency matrix — fills automatically from your uploaded framework and workforce.")}</p>
        {row(t("Organisation Setup"), r.setupDone, r.setupDone ? t("Cycle, structure and job-level bands defined") : t("Define the organisation, structure and job levels"), "setup")}
        {row(t("Data Import — 2 required + 1 optional"), r.importDone, r.importDone ? (r.cfDone ? t("Employee master, job descriptions and competency framework applied") : t("Employee master and job descriptions applied · competency framework optional, not provided")) : t("{n} of 2 required sources imported", { n: impReq }), "import")}
        {row(t("Framework — build & lock"), r.frameworkBuilt, r.frameworkBuilt ? t("Built from your uploaded sources") : t("Builds once the two required files are in (competency framework optional)"), "framework")}
      </div>
    </>
  );
}

export interface GateInfo {
  blockedBy: { id: string; label: string; gateText: string } | null;
  revision: { id: string; label: string; reason: string } | null;
  /** The blocking / revised stage's screen is in the viewer's own menu (show an Open link). */
  canOpenBlocking: boolean;
  canOpenRevision: boolean;
}

// Button words that stay clickable on read-only screens (matched in English and in the UI language).
const SAFE_WORDS = [tx("Close"), tx("Cancel"), tx("Back"), tx("Done"), tx("View"), tx("Open"), tx("Preview"), tx("Show"), tx("Hide"), tx("More"), tx("Less"), tx("Export"), tx("Download"), tx("Print"), tx("Next"), tx("Previous")];

/**
 * Pipeline quality-gate shell (BRD v2.1 §10.3). When an upstream stage hasn't passed its quality
 * gate, the screen still renders (so the data can be read) but is read-only: action buttons,
 * switches, uploads and form submits inside are blocked, while tabs, filters, drill-downs, close
 * and export controls keep working. An upstream locked artifact that the HR Head has unlocked is
 * flagged "Unlocked — under revision".
 */
export function GateShell({ gate, children }: { gate: GateInfo; children: React.ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [nudge, setNudge] = useState(false);
  const readOnly = !!gate.blockedBy;

  useEffect(() => {
    const el = ref.current;
    if (!el || !readOnly) return;
    const SAFE_AREA = ".tabs, .seg, .mfilt, .filters, .sel, .expandbtn, .ro-banner, [data-ro-allow]";
    const SAFE_TEXT = /^(close|cancel|back|done|×|✕|‹|›|view|open|preview|show|hide|more|less|export|download|csv|ical|xlsx|print|next|prev|previous)\b/i;
    // The same safe words in the current UI language, so read-only screens behave the same in every language.
    const SAFE_LOCAL = SAFE_WORDS
      .map((w) => t(w).toLowerCase()).filter((w, i, a) => a.indexOf(w) === i);
    const allowed = (el2: HTMLElement) => {
      const txt = (el2.textContent || "").trim();
      return !!el2.closest(SAFE_AREA) || SAFE_TEXT.test(txt) || SAFE_LOCAL.some((w) => txt.toLowerCase().startsWith(w));
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const block = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      setNudge(true);
      clearTimeout(timer);
      timer = setTimeout(() => setNudge(false), 2200);
    };
    const onClick = (e: MouseEvent) => {
      const tgt = (e.target as HTMLElement | null)?.closest("button, .sw, label.upl, .upl, input[type=checkbox], input[type=radio], input[type=file]") as HTMLElement | null;
      if (!tgt || !el.contains(tgt) || allowed(tgt)) return;
      block(e);
    };
    const onChange = (e: Event) => {
      const tgt = e.target as HTMLElement | null;
      if (!tgt || !(tgt instanceof HTMLSelectElement || (tgt instanceof HTMLInputElement && /checkbox|radio|file/.test(tgt.type)))) return;
      if (allowed(tgt)) return;
      block(e);
    };
    const onSubmit = (e: Event) => block(e);
    el.addEventListener("click", onClick, true);
    el.addEventListener("change", onChange, true);
    el.addEventListener("submit", onSubmit, true);
    return () => {
      el.removeEventListener("click", onClick, true);
      el.removeEventListener("change", onChange, true);
      el.removeEventListener("submit", onSubmit, true);
      clearTimeout(timer);
    };
  }, [readOnly, t]);

  const banner = (tone: "brass" | "pine", head: string, body: React.ReactNode, href: string | null, linkLabel: string) => (
    <div className="anchornote ro-banner" style={tone === "brass" ? { background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" } : undefined}>
      <div style={{ flex: 1 }}><b>{head}</b> {body}</div>
      {href && <Link className="btn ghost" style={{ padding: "5px 12px", whiteSpace: "nowrap" }} href={href}>{linkLabel}</Link>}
    </div>
  );

  // Whole sentence translated; {stage} marks where the bold stage name goes.
  const [waitPre, waitPost] = gate.blockedBy
    ? t("waiting on {stage}: this screen opens for editing once {condition}.", { condition: t(gate.blockedBy.gateText) }).split("{stage}")
    : ["", ""];

  return (
    <div ref={ref} className={readOnly ? "ro-shell" : undefined}>
      {readOnly && <style>{`.ro-shell .btn:not(.ghost), .ro-shell .sw, .ro-shell .upl { opacity:.5; cursor:not-allowed; } .ro-shell .ro-banner .btn { opacity:1; cursor:pointer; }`}</style>}
      {gate.blockedBy && banner(
        "brass",
        t("Read-only —"),
        <>{waitPre}<b>{t(gate.blockedBy.label)}</b>{waitPost}{nudge && <span style={{ fontWeight: 700 }}> {t("Actions are disabled until then.")}</span>}</>,
        gate.canOpenBlocking ? `/${gate.blockedBy.id === "survey_analysis" ? "survey" : gate.blockedBy.id}` : null,
        t("Open {stage} ›", { stage: t(gate.blockedBy.label) }),
      )}
      {gate.revision && banner(
        "pine",
        t("Unlocked — under revision."),
        <>{gate.revision.reason
          ? t("The {stage} was unlocked by the HR Head and is back in Draft (reason: “{reason}”). Figures on this screen may change until it is re-locked.", { stage: t(gate.revision.label), reason: gate.revision.reason })
          : t("The {stage} was unlocked by the HR Head and is back in Draft. Figures on this screen may change until it is re-locked.", { stage: t(gate.revision.label) })}</>,
        gate.canOpenRevision ? `/${gate.revision.id}` : null,
        t("Open {stage} ›", { stage: t(gate.revision.label) }),
      )}
      {children}
    </div>
  );
}
