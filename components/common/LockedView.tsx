"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import type { Readiness } from "@/lib/readiness";

// Locked / empty state shown for every downstream screen until Setup → Import → Framework is
// complete (prototype v2.0 vLocked). Admins get "Open ›" links; other portals just see the wait.
export function LockedView({ title, desc, r, canOpen }: { title: string; desc: string; r: Readiness; canOpen: boolean }) {
  const impReq = [r.employeesDone, r.jdDone].filter(Boolean).length;
  const steps = [r.setupDone, r.importDone, r.frameworkBuilt].filter(Boolean).length;
  const row = (lbl: string, done: boolean, sub: string, go: string) => (
    <div key={lbl} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 15px", border: `1px solid ${done ? "var(--pine-200)" : "var(--line)"}`, borderRadius: 11, background: done ? "var(--pine-050)" : "#fff", marginBottom: 10 }}>
      <span style={{ width: 26, height: 26, borderRadius: "50%", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 13, flex: "0 0 26px", background: done ? "var(--pine)" : "#eef1ee", color: done ? "#fff" : "var(--muted-2)" }}>{done ? "✓" : ""}</span>
      <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13.5 }}>{lbl}</div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{sub}</div></div>
      {done ? <span style={{ fontSize: 11.5, color: "var(--g-ok)", fontWeight: 700 }}>Done</span>
        : canOpen ? <Link className="btn ghost" style={{ padding: "6px 13px" }} href={`/${go}`}>Open ›</Link> : null}
    </div>
  );
  return (
    <>
      <PageHeader title={title} subtitle={desc} />
      <div className="card" style={{ maxWidth: 640 }}>
        <div className="cardhead"><h3>Waiting on your data</h3><span className={`chip ${r.frameworkBuilt ? "" : "brass"}`}>{steps} of 3 steps</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 16px" }}>Nothing is shown here yet. Complete the three setup steps and this screen — along with the skills, competencies and the skill &amp; competency matrix — fills automatically from your uploaded framework and workforce.</p>
        {row("Organisation Setup", r.setupDone, r.setupDone ? "Cycle, structure and job-level bands defined" : "Define the organisation, structure and job levels", "setup")}
        {row("Data Import — 2 required + 1 optional", r.importDone, r.importDone ? (r.cfDone ? "Employee master, job descriptions and competency framework applied" : "Employee master and job descriptions applied · competency framework optional, not provided") : `${impReq} of 2 required sources imported`, "import")}
        {row("Framework — build & lock", r.frameworkBuilt, r.frameworkBuilt ? "Built from your uploaded sources" : "Builds once the two required files are in (competency framework optional)", "framework")}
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

/**
 * Pipeline quality-gate shell (BRD v2.1 §10.3). When an upstream stage hasn't passed its quality
 * gate, the screen still renders (so the data can be read) but is read-only: action buttons,
 * switches, uploads and form submits inside are blocked, while tabs, filters, drill-downs, close
 * and export controls keep working. An upstream locked artifact that the HR Head has unlocked is
 * flagged "Unlocked — under revision".
 */
export function GateShell({ gate, children }: { gate: GateInfo; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [nudge, setNudge] = useState(false);
  const readOnly = !!gate.blockedBy;

  useEffect(() => {
    const el = ref.current;
    if (!el || !readOnly) return;
    const SAFE_AREA = ".tabs, .seg, .mfilt, .filters, .sel, .expandbtn, .ro-banner, [data-ro-allow]";
    const SAFE_TEXT = /^(close|cancel|back|done|×|✕|‹|›|view|open|preview|show|hide|more|less|export|download|csv|ical|xlsx|print|next|prev|previous)\b/i;
    const allowed = (t: HTMLElement) => !!t.closest(SAFE_AREA) || SAFE_TEXT.test((t.textContent || "").trim());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const block = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      setNudge(true);
      clearTimeout(timer);
      timer = setTimeout(() => setNudge(false), 2200);
    };
    const onClick = (e: MouseEvent) => {
      const t = (e.target as HTMLElement | null)?.closest("button, .sw, label.upl, .upl, input[type=checkbox], input[type=radio], input[type=file]") as HTMLElement | null;
      if (!t || !el.contains(t) || allowed(t)) return;
      block(e);
    };
    const onChange = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!t || !(t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && /checkbox|radio|file/.test(t.type)))) return;
      if (allowed(t)) return;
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
  }, [readOnly]);

  const banner = (tone: "brass" | "pine", head: string, body: React.ReactNode, href: string | null, linkLabel: string) => (
    <div className="anchornote ro-banner" style={tone === "brass" ? { background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" } : undefined}>
      <div style={{ flex: 1 }}><b>{head}</b> {body}</div>
      {href && <Link className="btn ghost" style={{ padding: "5px 12px", whiteSpace: "nowrap" }} href={href}>{linkLabel}</Link>}
    </div>
  );

  return (
    <div ref={ref} className={readOnly ? "ro-shell" : undefined}>
      {readOnly && <style>{`.ro-shell .btn:not(.ghost), .ro-shell .sw, .ro-shell .upl { opacity:.5; cursor:not-allowed; } .ro-shell .ro-banner .btn { opacity:1; cursor:pointer; }`}</style>}
      {gate.blockedBy && banner(
        "brass",
        "Read-only —",
        <>waiting on <b>{gate.blockedBy.label}</b>: this screen opens for editing once {gate.blockedBy.gateText}.{nudge && <span style={{ fontWeight: 700 }}> Actions are disabled until then.</span>}</>,
        gate.canOpenBlocking ? `/${gate.blockedBy.id === "survey_analysis" ? "survey" : gate.blockedBy.id}` : null,
        `Open ${gate.blockedBy.label} ›`,
      )}
      {gate.revision && banner(
        "pine",
        "Unlocked — under revision.",
        <>The {gate.revision.label} was unlocked by the HR Head and is back in Draft{gate.revision.reason ? <> (reason: “{gate.revision.reason}”)</> : null}. Figures on this screen may change until it is re-locked.</>,
        gate.canOpenRevision ? `/${gate.revision.id}` : null,
        `Open ${gate.revision.label} ›`,
      )}
      {children}
    </div>
  );
}
