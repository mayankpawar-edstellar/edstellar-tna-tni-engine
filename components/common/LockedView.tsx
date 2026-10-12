import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import type { Readiness } from "@/lib/readiness";

// Locked / empty state shown for every downstream screen until Setup → Import → Framework is
// complete (prototype v2.0 vLocked). Admins get "Open ›" links; other portals just see the wait.
export function LockedView({ title, desc, r, canOpen }: { title: string; desc: string; r: Readiness; canOpen: boolean }) {
  const impReq = [r.employeesDone, r.jdDone].filter(Boolean).length;
  const steps = [r.setupDone, r.importDone, r.frameworkBuilt].filter(Boolean).length;
  const row = (lbl: string, done: boolean, sub: string, go: string) => (
    <div key={lbl} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 15px", border: `1px solid ${done ? "#cfe0d6" : "var(--line)"}`, borderRadius: 11, background: done ? "var(--pine-050)" : "#fff", marginBottom: 10 }}>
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
