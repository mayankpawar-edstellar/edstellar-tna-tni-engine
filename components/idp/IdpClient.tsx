"use client";
import { useState } from "react";
import Link from "next/link";
import { levelLabel } from "@/lib/constants";
import type { Portal } from "@/lib/constants";

type Level = "Individual" | "Department" | "Organisation";
type Kind = "skill" | "competency";

export interface IdpData {
  orgName: string;
  portal: Portal;
  fixedEmployeeId: string | null;
  levels: Level[];
  title: string;
  individuals: {
    id: string; name: string; role: string; dept: string; level: string; manager: string | null;
    needs: { name: string; kind: Kind; current: number; required: number; gap: number; criticality: string; intervention: string; priority: number; quarter: string | null }[];
    path: { name: string; kind: Kind; current: number; required: number; mode: string; quarter: string; prerequisite: boolean }[];
    pathSaved: boolean;
  }[];
  departments: { dept: string; headcount: number; needs: { name: string; headcount: number }[] }[];
  organisation: { total: number; programmes: { name: string; headcount: number; criticality: string }[] };
}

const CAP = 6;
const STATUSES = ["Not started", "In progress", "Done"] as const;

const lvlProg = (cur: number, req: number) => (
  <>current <b>{cur.toFixed(1)}</b> ({levelLabel(cur)}) → required <b>{req.toFixed(1)}</b> ({levelLabel(req)})</>
);
const heat = (g: number) => (g >= 2 ? "var(--g-crit)" : g >= 1.3 ? "var(--g-hi)" : g >= 0.7 ? "var(--g-mod)" : "var(--g-ok)");

export function IdpClient({ data }: { data: IdpData }) {
  const [level, setLevel] = useState<Level>("Individual");
  // No default employee (prototype v2.0) — the plan reveals once a person is picked,
  // except in the employee portal where it's always the signed-in person.
  const [empId, setEmpId] = useState(data.fixedEmployeeId ?? (data.individuals.length === 1 ? data.individuals[0].id : ""));
  const [dept, setDept] = useState(data.departments[0]?.dept ?? "");
  // Plan-item progress is tracked in-session against each focus area.
  const [progress, setProgress] = useState<Record<string, string>>({});
  const emp = data.individuals.find((e) => e.id === empId);
  const d = data.departments.find((x) => x.dept === dept) ?? data.departments[0];
  const fixed = !!data.fixedEmployeeId;

  // Route the learning-path link to the current portal's own path screen (keeps each login in its lane).
  const pathHref = (id: string) =>
    data.portal === "employee" ? "/me_path"
      : data.portal === "manager" ? `/mgr_paths?emp=${id}`
      : data.portal === "department" ? `/dh_paths?emp=${id}`
      : `/paths?emp=${id}`;

  const picker = (
    <select value={empId} onChange={(e) => setEmpId(e.target.value)} style={{ marginLeft: "auto", fontFamily: "inherit", fontSize: 12.5, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer" }}>
      {!emp && <option value="" disabled>Select an employee…</option>}
      {data.individuals.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
  );

  function individual() {
    if (!emp) {
      return (
        <div className="card"><div className="planhdr">
          <div className="ava" style={{ background: "#eef1ee", color: "var(--muted-2)" }}>?</div>
          <div><div style={{ fontWeight: 600, fontSize: 15 }}>Select an employee</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>Choose a person to reveal their development plan.</div></div>
          {picker}
        </div></div>
      );
    }
    const items = emp.needs.slice(0, CAP);
    const deferred = emp.needs.slice(CAP);
    const st = (n: string) => progress[emp.id + n] || "Not started";
    const done = items.filter((x) => st(x.name) === "Done").length;
    const inprog = items.filter((x) => st(x.name) === "In progress").length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    const initials = emp.name.split(" ").map((w) => w[0]).join("").replace(".", "").slice(0, 2);
    const maxP = Math.max(...emp.needs.map((n) => n.priority), 0);
    const prio = (p: number) => { const r = maxP ? p / maxP : 0; return r >= 0.5 ? ["High", "hi"] : r >= 0.2 ? ["Medium", "mod"] : ["Low", "ok"]; };
    return (
      <>
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="planhdr">
            <div className="ava">{initials}</div>
            <div><div style={{ fontWeight: 600, fontSize: 15 }}>{emp.name}</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{emp.role} · {emp.dept} · {emp.level}{emp.manager ? ` · reports to ${emp.manager}` : " · no manager (top of line)"}</div></div>
            {fixed ? <div style={{ marginLeft: "auto" }} /> : picker}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 14, fontSize: 12.5, color: "var(--muted)", flexWrap: "wrap" }}>
            <span><b style={{ color: "var(--ink)", fontSize: 15 }}>{items.length}</b> active <span style={{ color: "var(--muted-2)" }}>of {emp.needs.length} gaps</span></span>
            <span>{inprog} in progress</span>
            <span>{done} done</span>
            <div style={{ flex: 1, minWidth: 80, maxWidth: 240, height: 6, borderRadius: 4, background: "#eef1ee", overflow: "hidden" }}><i style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--pine)" }} /></div>
            <span><b style={{ color: "var(--ink)" }}>{pct}%</b></span>
          </div>
        </div>

        <div className="card pad0" style={{ marginBottom: 16 }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>Development plan — top {CAP} priorities</h3></div>
          <div className="actionrow" style={{ borderBottom: "2px solid var(--line)", fontSize: 11, fontWeight: 700, color: "var(--muted)" }}><div>Focus area</div><div>Action</div><div>Target</div><div>Priority</div><div>Status</div></div>
          {items.map((x) => {
            const [pt, pc] = prio(x.priority);
            return (
              <div className="actionrow" key={x.name}>
                <div><div style={{ fontWeight: 600 }}>{x.name} <span className={`kindtag ${x.kind}`}>{x.kind}</span></div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{lvlProg(x.current, x.required)} · gap {x.gap}</div></div>
                <div><span className="akind">{x.intervention}</span></div>
                <div><span className="bandpill">{x.quarter}</span></div>
                <div><span className={`sev ${pc}`}>{pt}</span></div>
                <div><select className="stsel" value={st(x.name)} onChange={(e) => setProgress((p) => ({ ...p, [emp.id + x.name]: e.target.value }))}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
              </div>
            );
          })}
        </div>

        {deferred.length > 0 && (
          <div className="card pad0">
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-2)" }}><h3 style={{ fontSize: 14 }}>Deferred <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>— {deferred.length} lower-priority gaps</span></h3></div>
            <table><thead><tr><th>Focus area</th><th>Level</th><th>Gap</th><th>Priority</th></tr></thead>
              <tbody>{deferred.map((x) => { const [pt, pc] = prio(x.priority); return (
                <tr key={x.name}><td style={{ fontWeight: 600 }}>{x.name} <span className={`kindtag ${x.kind}`}>{x.kind}</span></td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{x.current.toFixed(1)} ({levelLabel(x.current)}) → {x.required.toFixed(1)} ({levelLabel(x.required)})</td><td className="gapnum" style={{ color: heat(x.gap) }}>{x.gap}</td><td><span className={`sev ${pc}`}>{pt}</span></td></tr>
              ); })}</tbody></table>
          </div>
        )}

        <div className="card pad0" style={{ marginTop: 16 }}>
          <div style={{ padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--line)" }}>
            <h3>Learning path <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12.5 }}>— the same priorities, sequenced{emp.pathSaved ? "" : " (draft order — generate the full path to pace it)"}</span></h3>
            <Link className="btn ghost" href={pathHref(emp.id)}>Open full path ›</Link>
          </div>
          <div style={{ padding: "6px 20px 14px" }}>
            {emp.path.map((s, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: i < emp.path.length - 1 ? "1px solid var(--line-2)" : undefined }}>
                <span style={{ flex: "0 0 24px", width: 24, height: 24, borderRadius: 7, background: "var(--pine-050)", color: "var(--pine)", display: "grid", placeItems: "center", fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: 12 }}>{i + 1}</span>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13 }}>{s.name} <span className={`kindtag ${s.kind}`}>{s.kind}</span>{s.prerequisite && <> <span className="pre">builds on previous</span></>}</div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{lvlProg(s.current, s.required)} · {s.mode}</div></div>
                {s.quarter && <span className="bandpill">{s.quarter}</span>}
              </div>
            ))}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="ph"><div><h1 className="serif">{data.title}</h1><p>Individual plans roll up to department, then to the organisation.</p></div>
        {data.levels.length > 1 && (
          <div className="seg">
            {data.levels.map((l) => <button key={l} className={level === l ? "on" : ""} onClick={() => setLevel(l)}>{l}</button>)}
          </div>
        )}
      </div>

      {level === "Individual" && individual()}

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
