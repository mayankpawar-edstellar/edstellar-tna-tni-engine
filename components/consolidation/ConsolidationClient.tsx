"use client";
import { useState } from "react";
import { ProfileDrill } from "@/components/gaps/GapClient";
import type { EmployeeProfile } from "@/lib/analysis/gaps";

export interface ConsolidationData {
  employees: {
    id: string; name: string; dept: string; role: string; level: string;
    needs: { itemType: string; name: string; domain: string | null; criticality: string; required: number; current: number; gap: number; self: number | null; manager: number | null; lowConfidence: boolean; triangulation: string | null; cohortThemes: string[] }[];
  }[];
  /** Distinct organisation-level needs, ranked by gap importance. */
  needs: {
    key: string; name: string; kind: string; criticality: string; people: number; avgGap: number;
    selfN: number; mgrN: number; fgd: boolean; requests: number;
    triangulation: string | null; rootCause: string | null;
    emps: { id: string; name: string; dept: string; gap: number }[];
  }[];
  /** Net-new needs surfaced only in focus groups (Extends). */
  netNew: { name: string; kind: string; rootCause: string; affected: string | null }[];
  funnel: { selfSig: number; mgrSig: number; fgdMatched: number; requests: number; perPerson: number };
}

function heatColor(gap: number): string {
  if (gap >= 2) return "var(--g-crit)";
  if (gap >= 1.3) return "var(--g-hi)";
  if (gap >= 0.7) return "var(--g-mod)";
  return "var(--g-ok)";
}
const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };
const greyCrit = { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" };

/** Where a reconciled need goes next, from its focus-group verdict. */
function needRouting(dir: string | null): { label: string; cls: string; why: string } {
  if (dir === "Contradicts") return { label: "Held · non-training", cls: "contra", why: "Focus groups trace this to process/tooling — held before any spend." };
  if (dir === "Extends") return { label: "Framework review", cls: "extend", why: "Surfaced beyond the survey — routed to the framework, not the plan." };
  return { label: "Training · TNI", cls: "corrob", why: "A measured skills gap — feeds a training need indicator." };
}

export function ConsolidationClient({ data }: { data: ConsolidationData }) {
  const [mode, setMode] = useState<"need" | "person">("need");
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);

  async function openProfile(employeeId: string) {
    const res = await fetch(`/api/gaps/employee?employeeId=${employeeId}`);
    const d = await res.json();
    if (res.ok) setProfile(d.profile);
  }

  return (
    <>
      <div className="ph"><div><h1 className="serif">Consolidation</h1><p>The pivot of the cycle: every capability signal — self-assessment, manager rating, focus groups and employee requests — reconciled into one <b>deduplicated, source-traced</b> set of needs. This reconciled set is the single input to Gap Analysis, the TNA report and TNI.</p></div></div>
      <div className="seg" style={{ marginBottom: 16 }}>
        <button className={mode === "need" ? "on" : ""} onClick={() => setMode("need")}>By need · organisation</button>
        <button className={mode === "person" ? "on" : ""} onClick={() => setMode("person")}>By person</button>
      </div>
      {mode === "need" ? <ByNeed data={data} onEmployee={openProfile} /> : <ByPerson data={data} />}
      {profile && <ProfileDrill profile={profile} scale={[]} onClose={() => setProfile(null)} />}
    </>
  );
}

function ByNeed({ data, onEmployee }: { data: ConsolidationData; onEmployee: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const f = data.funnel;
  const raw = f.selfSig + f.mgrSig + f.fgdMatched + f.requests;
  const distinct = data.needs.length + data.netNew.length;
  const held = data.needs.filter((n) => n.triangulation === "Contradicts").length;
  const corr = data.needs.filter((n) => n.triangulation === "Corroborates").length;
  const extendItems = data.needs.filter((n) => n.triangulation === "Extends").length;
  const routeTraining = data.needs.length - held - extendItems;
  const routeFramework = data.netNew.length + extendItems;

  const step = (num: number, val: number, lab: string, sub: string) => (
    <div style={{ flex: 1, minWidth: 0 }}><div className="card" style={{ margin: 0, textAlign: "center", padding: "16px 12px" }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".04em" }}>STEP {num}</div>
      <div style={{ fontFamily: "'Fraunces',serif", fontSize: 26, fontWeight: 600, margin: "4px 0 2px" }}>{val.toLocaleString()}</div>
      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{lab}</div>
      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>{sub}</div>
    </div></div>
  );
  const arrow = <div style={{ flex: "0 0 auto", display: "flex", alignItems: "center", color: "var(--muted-2)", fontSize: 20, padding: "0 2px" }}>→</div>;
  const srcChip = (txt: string, n: number | null, on: boolean) => (
    <span key={txt} style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 20, border: `1px solid ${on ? "var(--pine)" : "var(--line)"}`, background: on ? "var(--pine-050)" : "#fff", color: on ? "var(--pine)" : "var(--muted-2)", marginRight: 4, whiteSpace: "nowrap" }}>{txt}{n != null && on ? ` ${n}` : ""}</span>
  );

  return (
    <>
      <div className="anchornote"><div><b>Many signals in, one clean list out.</b> The same need raised by a person&apos;s self-rating, their manager and a focus group is collapsed into a single need; the same need across many people becomes one demand item with a headcount. Nothing is lost — every row keeps its source trace.</div></div>

      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: "4px 0 8px" }}>The reconciliation funnel</div>
      <div style={{ display: "flex", alignItems: "stretch", gap: 6, marginBottom: 8 }}>
        {step(1, raw, "Raw signals", "self · manager · focus groups · requests")}{arrow}
        {step(2, f.perPerson, "Per-person needs", "same-person duplicates merged")}{arrow}
        {step(3, distinct, "Distinct org needs", "deduplicated across people")}{arrow}
        {step(4, distinct, "Routed to action", `${routeTraining} training · ${held} held · ${routeFramework} framework`)}
      </div>
      <div style={{ fontSize: 11, color: "var(--muted-2)", marginBottom: 16 }}>Computed live from this cycle: {f.selfSig.toLocaleString()} self and {f.mgrSig.toLocaleString()} manager signals, {f.fgdMatched} focus-group-matched needs and {f.requests} employee requests (a demand signal folded in at consolidation).</div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">Distinct needs</div><div className="val">{distinct}</div></div>
        <div className="kpi"><div className="lab">Corroborated by FGD</div><div className="val">{corr}</div></div>
        <div className="kpi"><div className="lab">Contradicted (held)</div><div className="val">{held}</div></div>
        <div className="kpi"><div className="lab">Net-new (extend)</div><div className="val">{data.netNew.length}</div></div>
      </div>

      <div className="card pad0" style={{ marginBottom: 16 }}>
        <div style={{ padding: "16px 20px 4px" }}><h3>Distinct need set — organisation</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 10px" }}>One row per reconciled need. <b>People</b> is how many the need affects; <b>Sources</b> shows which channels raised it; <b>Routing</b> is where it goes next. Click a row to see the people behind it.</p></div>
        <table>
          <thead><tr><th>Need</th><th>Kind</th><th>People</th><th>Avg gap</th><th>Criticality</th><th>Sources</th><th>Triangulation</th><th>Routing</th></tr></thead>
          <tbody>
            {data.needs.length === 0 && data.netNew.length === 0 && <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--muted)", padding: 22 }}>No open needs — complete the survey and focus groups first.</td></tr>}
            {data.needs.map((n) => {
              const rt = needRouting(n.triangulation);
              const isOpen = open === n.key;
              return [
                <tr key={n.key} className="clickrow" onClick={() => setOpen(isOpen ? null : n.key)}>
                  <td style={{ fontWeight: 600 }}>{n.name} {isOpen ? "▾" : "▸"}</td>
                  <td><span className="pill">{n.kind}</span></td>
                  <td>{n.people}</td>
                  <td className="gapnum" style={{ color: heatColor(n.avgGap) }}>{n.avgGap.toFixed(1)}</td>
                  <td><span className="crit" style={n.criticality !== "C1" ? greyCrit : {}}>{n.criticality}</span></td>
                  <td>{srcChip("Self", n.selfN, n.selfN > 0)}{srcChip("Mgr", n.mgrN, n.mgrN > 0)}{srcChip("FGD", null, n.fgd)}{srcChip("Req", n.requests, n.requests > 0)}</td>
                  <td>{n.triangulation ? <span className={`tag ${DIRCLS[n.triangulation]}`}>{n.triangulation}</span> : <span style={{ color: "var(--muted-2)", fontSize: 11 }}>—</span>}</td>
                  <td><span className={`tag ${rt.cls}`}>{rt.label}</span></td>
                </tr>,
                isOpen && (
                  <tr key={n.key + ":x"}><td colSpan={8} style={{ background: "var(--pine-050)", padding: "12px 16px" }}>
                    <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 8 }}><b>{n.emps.length} {n.emps.length === 1 ? "person" : "people"}</b> behind this need · {rt.why}{n.rootCause && n.triangulation ? ` Root cause: ${n.rootCause}.` : ""} Click a name for their full profile.</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {n.emps.map((e) => <span key={e.id} className="memchip" style={{ cursor: "pointer" }} onClick={() => onEmployee(e.id)}>{e.name} <span className="dep">{e.dept} · {e.gap.toFixed(1)}</span></span>)}
                    </div>
                  </td></tr>
                ),
              ];
            })}
            {data.netNew.map((n, i) => (
              <tr key={"nn" + i}>
                <td style={{ fontWeight: 600 }}>{n.name} <span className="kindtag" style={{ background: "var(--brass-050)", color: "#795618", borderColor: "#e8d6ad" }}>net-new</span></td>
                <td><span className="pill">{n.kind}</span></td>
                <td style={{ color: "var(--muted-2)" }}>—</td>
                <td style={{ color: "var(--muted-2)" }}>—</td>
                <td><span style={{ color: "var(--muted-2)", fontSize: 11 }}>—</span></td>
                <td>{srcChip("Self", null, false)}{srcChip("Mgr", null, false)}{srcChip("FGD", null, true)}{srcChip("Req", null, false)}</td>
                <td><span className="tag extend">Extends</span></td>
                <td><span className="tag extend">Framework review</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ padding: "12px 20px", fontSize: 11.5, color: "var(--muted-2)", borderTop: "1px solid var(--line)" }}>This deduplicated, source-traced set is the single input to Gap Analysis, the TNA report and TNI. <b style={{ color: "var(--g-hi)" }}>Held</b> needs carry their focus-group root cause into non-training routing; <b style={{ color: "#795618" }}>net-new</b> needs go to framework review, not the plan.</div>
      </div>
    </>
  );
}

function ByPerson({ data }: { data: ConsolidationData }) {
  const [sel, setSel] = useState(data.employees[0]?.id ?? "");
  const emp = data.employees.find((e) => e.id === sel) ?? data.employees[0];

  return (
    <>
      <div className="anchornote"><div><b>One person&apos;s reconciled needs.</b> The same gap raised by self-rating, by the manager, and in this person&apos;s focus group is collapsed into a single need — the source trace is kept, not lost. This is the drill / audit view of the organisation set. Focus-group themes attach at cohort level (never &ldquo;what this individual said&rdquo;).</div></div>

      <div className="filters">
        <div className="sel"><label>Employee</label><select value={sel} onChange={(e) => setSel(e.target.value)}>{data.employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.dept} ({e.needs.length} needs)</option>)}</select></div>
      </div>

      {emp && (
        <div className="card pad0">
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}>
            <h3>{emp.name}</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{emp.role} · {emp.dept} · {emp.level} — {emp.needs.length} reconciled need{emp.needs.length !== 1 ? "s" : ""}</p>
          </div>
          <table>
            <thead><tr><th>Need</th><th>Domain</th><th>Req</th><th>Current</th><th>Gap</th><th>Crit</th><th>Source trace</th><th>Triangulation</th><th>Routing</th></tr></thead>
            <tbody>
              {emp.needs.map((n, i) => {
                const rt = needRouting(n.triangulation);
                return (
                  <tr key={i}>
                    <td style={{ fontWeight: 600 }}>{n.name}{n.itemType === "competency" && <span className="pill" style={{ marginLeft: 6 }}>comp</span>}</td>
                    <td>{n.domain ? <span className="pill">{n.domain}</span> : "—"}</td>
                    <td>{n.required}</td>
                    <td>{n.current}{n.lowConfidence && <span className="lowconf" style={{ marginLeft: 4 }}>self-only</span>}</td>
                    <td className="gapnum" style={{ color: heatColor(n.gap) }}>{n.gap.toFixed(1)}</td>
                    <td><span className="crit" style={n.criticality !== "C1" ? greyCrit : {}}>{n.criticality}</span></td>
                    <td style={{ fontSize: 11.5 }}>
                      <span className="src">self {n.self ?? "—"}</span> <span className="src">mgr {n.manager ?? "—"}</span>
                      {n.cohortThemes.length > 0 && <span className="src" style={{ background: "var(--brass-050)", color: "#795618" }}>FGD ×{n.cohortThemes.length}</span>}
                    </td>
                    <td>{n.triangulation ? <span className={`tag ${DIRCLS[n.triangulation]}`}>{n.triangulation}</span> : <span style={{ color: "var(--muted-2)", fontSize: 12 }}>—</span>}</td>
                    <td><span className={`tag ${rt.cls}`}>{rt.label}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 10 }}>Manager ratings anchor the gap; self is a low-confidence fallback where the manager rating is absent. Contradicted needs are held for non-training routing.</p>
    </>
  );
}
