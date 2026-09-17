"use client";
import { useState } from "react";

import { Icon } from "@/components/Icon";

export interface PathsData {
  fixed: boolean;
  employees: { id: string; name: string; role: string; dept: string }[];
  selectedId: string;
  aiConfigured: boolean;
  canEdit: boolean;
  canGenerate: boolean;
  steps: { id: string; order: number; title: string; itemName: string; currentLevel: number; targetLevel: number; intervention: string; quarter: string | null; prerequisite: boolean; status: string; isModified: boolean }[];
}

const INTERVENTIONS = ["Formal training", "On-the-job", "Coaching", "Mentoring"];

export function PathsClient({ data }: { data: PathsData }) {
  
  const [empId, setEmpId] = useState(data.selectedId);
  const [steps, setSteps] = useState(data.steps);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const emp = data.employees.find((e) => e.id === empId);

  async function loadSteps(id: string) {
    const res = await fetch(`/api/paths?employeeId=${id}`);
    const d = await res.json();
    setSteps(d.steps ?? []);
  }
  async function selectEmp(id: string) {
    setEmpId(id);
    await loadSteps(id);
  }
  async function generate() {
    setBusy(true); setErr(null);
    const res = await fetch("/api/paths/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ employeeId: empId }) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Failed"); return; }
    await loadSteps(empId);
  }
  async function updateStep(stepId: string, patch: Record<string, unknown>) {
    await fetch("/api/paths/step", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stepId, ...patch }) });
    await loadSteps(empId);
  }

  const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "5px 8px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };

  return (
    <>
      <div className="ph"><div><h1 className="serif">Learning Paths</h1><p>AI-personalised, sequenced learning paths per employee — prerequisites first, paced against available training capacity. Each step is Accept / Modify / Manual.</p></div>
        {data.canGenerate && <button className="btn" disabled={busy || !data.aiConfigured} onClick={generate}><Icon name="cpu" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />{busy ? "Sequencing…" : steps.length ? "Regenerate path" : "Generate path"}</button>}
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      {!data.fixed && (
        <div className="filters"><div className="sel"><label>Employee</label><select value={empId} onChange={(e) => selectEmp(e.target.value)}>{data.employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.role}</option>)}</select></div></div>
      )}

      {emp && <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 14 }}>Path for <b style={{ color: "var(--ink)" }}>{emp.name}</b> · {emp.role} · {emp.dept}</div>}

      {steps.length === 0 ? (
        <div className="emptybox">No path yet. {data.canGenerate ? "Click “Generate path” to sequence this person’s gaps with AI." : ""}</div>
      ) : (
        <div className="stepflow">
          {steps.map((s, i) => (
            <div className="step" key={s.id}>
              <div className="dotcol"><div className="num">{i + 1}</div>{i < steps.length - 1 && <div className="line" />}</div>
              <div className="body">
                <div className="st-nm">{s.title}{s.prerequisite && <span className="pre" style={{ marginLeft: 8 }}>prerequisite</span>}{s.isModified && <span className="customtag">modified</span>}</div>
                <div className="st-meta">
                  <span>{s.itemName}</span>
                  <span className="lvlbadge">L{s.currentLevel} → L{s.targetLevel}</span>
                  {editing === s.id ? (
                    <>
                      <select style={sel} defaultValue={s.intervention} onChange={(e) => updateStep(s.id, { intervention: e.target.value })}>{INTERVENTIONS.map((o) => <option key={o}>{o}</option>)}</select>
                      <select style={sel} defaultValue={s.quarter ?? "Q1"} onChange={(e) => updateStep(s.id, { quarter: e.target.value })}>{["Q1", "Q2", "Q3", "Q4"].map((o) => <option key={o}>{o}</option>)}</select>
                      <button className="expandbtn" onClick={() => setEditing(null)}>Done</button>
                    </>
                  ) : (
                    <><span className="pill">{s.intervention}</span><span className="pill">{s.quarter}</span></>
                  )}
                </div>
                {data.canEdit && editing !== s.id && (
                  <div className="control3" style={{ marginTop: 8, marginLeft: 0 }}>
                    <span className={s.status === "accept" ? "a" : ""} style={{ cursor: "pointer" }} onClick={() => updateStep(s.id, { status: "accept" })}>Accept</span>
                    <span className={s.status === "modify" ? "a" : ""} style={{ cursor: "pointer" }} onClick={() => { updateStep(s.id, { status: "modify" }); setEditing(s.id); }}>Modify</span>
                    <span className={s.status === "manual" ? "a" : ""} style={{ cursor: "pointer" }} onClick={() => updateStep(s.id, { status: "manual" })}>Manual</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {steps.length > 0 && <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 10 }}>Abstract sequence — skills/competencies with an intervention per step, not named courses. AI-generated and human-reviewable; edits protected by is_modified.</p>}
    </>
  );
}
