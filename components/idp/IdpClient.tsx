"use client";
import { useState } from "react";
import { LEVEL_NAME } from "@/lib/constants";

export interface IdpData {
  orgName: string;
  individuals: { id: string; name: string; role: string; dept: string; needs: { name: string; current: number; required: number; intervention: string }[] }[];
  departments: { dept: string; headcount: number; needs: { name: string; headcount: number }[] }[];
  organisation: { total: number; programmes: { name: string; headcount: number; criticality: string }[] };
}

export function IdpClient({ data }: { data: IdpData }) {
  const [level, setLevel] = useState<"Individual" | "Department" | "Organisation">("Individual");
  const [empId, setEmpId] = useState(data.individuals[0]?.id ?? "");
  const [dept, setDept] = useState(data.departments[0]?.dept ?? "");
  const emp = data.individuals.find((e) => e.id === empId) ?? data.individuals[0];
  const d = data.departments.find((x) => x.dept === dept) ?? data.departments[0];

  return (
    <>
      <div className="ph"><div><h1 className="serif">Development Plans</h1><p>The same needs at three altitudes — individual, department, organisation — made coherent by the deduplication engine. One source of truth, three views.</p></div></div>

      <div className="seg" style={{ marginBottom: 18 }}>
        {(["Individual", "Department", "Organisation"] as const).map((l) => (
          <button key={l} className={level === l ? "on" : ""} onClick={() => setLevel(l)}>{l}</button>
        ))}
      </div>

      {level === "Individual" && emp && (
        <>
          <div className="filters"><div className="sel"><label>Employee</label><select value={empId} onChange={(e) => setEmpId(e.target.value)}>{data.individuals.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.role}</option>)}</select></div></div>
          <div className="card pad0">
            <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>{emp.name}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{emp.role} · {emp.dept} — personal plan with sequenced interventions ({emp.needs.length} needs)</p></div>
            <table>
              <thead><tr><th>Skill / competency</th><th>Current</th><th>Required</th><th>Intervention</th></tr></thead>
              <tbody>{emp.needs.map((n, i) => (
                <tr key={i}><td style={{ fontWeight: 600 }}>{n.name}</td><td><span className="lvlbadge">{LEVEL_NAME[n.current] || n.current}</span></td><td><span className="lvlbadge">{LEVEL_NAME[n.required] || n.required}</span></td><td style={{ color: "var(--muted)" }}>{n.intervention}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}

      {level === "Department" && d && (
        <>
          <div className="filters"><div className="sel"><label>Department</label><select value={dept} onChange={(e) => setDept(e.target.value)}>{data.departments.map((x) => <option key={x.dept}>{x.dept}</option>)}</select></div></div>
          <div className="card pad0">
            <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>{d.dept}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{d.headcount} people · shared needs deduplicated into cohorts</p></div>
            <table><thead><tr><th>Need</th><th>People with this need (cohort)</th></tr></thead>
              <tbody>{d.needs.map((n, i) => <tr key={i}><td style={{ fontWeight: 600 }}>{n.name}</td><td>{n.headcount}</td></tr>)}</tbody></table>
          </div>
        </>
      )}

      {level === "Organisation" && (
        <div className="card pad0">
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>{data.orgName}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{data.organisation.total} people · {data.organisation.programmes.length} programmes sequenced across the year</p></div>
          {data.organisation.programmes.length === 0 ? <div style={{ padding: 20, color: "var(--muted)" }}>Generate programmes in TNI to populate the organisation plan.</div> :
            <table><thead><tr><th>Programme</th><th>Headcount</th><th>Criticality</th></tr></thead>
              <tbody>{data.organisation.programmes.map((p, i) => <tr key={i}><td style={{ fontWeight: 600 }}>{p.name}</td><td>{p.headcount}</td><td><span className="crit" style={p.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{p.criticality}</span></td></tr>)}</tbody></table>}
        </div>
      )}
    </>
  );
}
