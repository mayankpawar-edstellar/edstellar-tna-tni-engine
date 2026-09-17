"use client";
import { useState } from "react";

export interface ConsolidationData {
  totalNeeds: number;
  themedItems: number;
  employees: {
    id: string; name: string; dept: string; role: string; level: string;
    needs: { itemType: string; name: string; domain: string | null; criticality: string; required: number; current: number; gap: number; self: number | null; manager: number | null; lowConfidence: boolean; triangulation: string | null; cohortThemes: string[] }[];
  }[];
}

function heatColor(gap: number): string {
  if (gap >= 2) return "var(--g-crit)";
  if (gap >= 1.3) return "var(--g-hi)";
  if (gap >= 0.7) return "var(--g-mod)";
  return "var(--g-ok)";
}
const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };

export function ConsolidationClient({ data }: { data: ConsolidationData }) {
  const [sel, setSel] = useState(data.employees[0]?.id ?? "");
  const emp = data.employees.find((e) => e.id === sel) ?? data.employees[0];

  return (
    <>
      <div className="ph"><div><h1 className="serif">Consolidation &amp; Triangulation</h1><p>Two channels into one reconciled need set per person, with a full source trace. Self and manager are individual sources; focus-group themes attach at cohort level (a theme relevant to the person&apos;s role, department or level — never &ldquo;what this individual said&rdquo;).</p></div></div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">People with needs</div><div className="val">{data.employees.length}</div></div>
        <div className="kpi"><div className="lab">Consolidated needs</div><div className="val">{data.totalNeeds}</div></div>
        <div className="kpi"><div className="lab">Items with FGD themes</div><div className="val">{data.themedItems}</div></div>
      </div>

      <div className="filters">
        <div className="sel"><label>Employee</label><select value={sel} onChange={(e) => setSel(e.target.value)}>{data.employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.dept} ({e.needs.length} needs)</option>)}</select></div>
      </div>

      {emp && (
        <div className="card pad0">
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}>
            <h3>{emp.name}</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{emp.role} · {emp.dept} · {emp.level} — {emp.needs.length} consolidated need{emp.needs.length !== 1 ? "s" : ""}</p>
          </div>
          <table>
            <thead><tr><th>Need</th><th>Domain</th><th>Req</th><th>Current</th><th>Gap</th><th>Crit</th><th>Source trace</th><th>Triangulation</th></tr></thead>
            <tbody>
              {emp.needs.map((n, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: 600 }}>{n.name}{n.itemType === "competency" && <span className="pill" style={{ marginLeft: 6 }}>comp</span>}</td>
                  <td>{n.domain ? <span className="pill">{n.domain}</span> : "—"}</td>
                  <td>{n.required}</td>
                  <td>{n.current}{n.lowConfidence && <span className="lowconf" style={{ marginLeft: 4 }}>self-only</span>}</td>
                  <td className="gapnum" style={{ color: heatColor(n.gap) }}>{n.gap.toFixed(1)}</td>
                  <td><span className="crit" style={n.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{n.criticality}</span></td>
                  <td style={{ fontSize: 11.5 }}>
                    <span className="src">self {n.self ?? "—"}</span> <span className="src">mgr {n.manager ?? "—"}</span>
                    {n.cohortThemes.length > 0 && <span className="src" style={{ background: "var(--brass-050)", color: "#795618" }}>FGD ×{n.cohortThemes.length}</span>}
                  </td>
                  <td>{n.triangulation ? <span className={`tag ${DIRCLS[n.triangulation]}`}>{n.triangulation}</span> : <span style={{ color: "var(--muted-2)", fontSize: 12 }}>—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 10 }}>Each need is collapsed from its sources into one row, keeping the trace. Manager ratings anchor the gap; self is a low-confidence fallback where the manager rating is absent. Contradicted needs are held for non-training routing.</p>
    </>
  );
}
