"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Portal } from "@/lib/constants";
import { INTERVENTIONS, levelWithName } from "@/lib/rules";
import { GapBandChip, GapValue } from "@/components/common/GapUi";
import { DefaultedBadge } from "@/components/tni/Defaulted";
import type { IndividualPlan, PlanLine } from "@/components/idp/planData";

type Level = "Individual" | "Department" | "Organisation";
type Kind = "skill" | "competency";

export interface IdpData {
  orgName: string;
  portal: Portal;
  fixedEmployeeId: string | null;
  initialEmployeeId?: string | null;
  /** The signed-in user's own employee id ("Share with manager" shows only for the plan owner). */
  viewerEmployeeId: string | null;
  levels: Level[];
  title: string;
  /** Active priorities per person (OrgSettings.idpActiveCap). */
  cap: number;
  /** §11.4: own view with the manager rating hidden — show self, required and the gap band only. */
  restricted: boolean;
  /** Manager for their team (idp.edit E). */
  canEditStatus: boolean;
  /** Employee may propose a status (OrgSettings.employeeIdpStatus = "propose"). */
  canProposeStatus: boolean;
  individuals: (IndividualPlan & {
    path: { name: string; kind: Kind; current: number; required: number; mode: string; quarter: string; prerequisiteOrder: number | null }[];
    pathSaved: boolean;
  })[];
  departments: { dept: string; headcount: number; needs: { name: string; kind: Kind; people: number; avgGap: number; priority: number; criticality: string; criticalityDefaulted: boolean }[] }[];
  organisation: { total: number; programmes: { rank: number; name: string; domain: string | null; headcount: number; priority: number; criticality: string; criticalityDefaulted: boolean }[] };
}

const STATUSES = ["Not started", "In progress", "Done"] as const;
const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];
const greyCrit = { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" };

export function IdpClient({ data }: { data: IdpData }) {
  const router = useRouter();
  const [level, setLevel] = useState<Level>("Individual");
  // No default employee (prototype v2.0) — the plan reveals once a person is picked,
  // except in the employee portal where it's always the signed-in person.
  const [empId, setEmpId] = useState(data.fixedEmployeeId ?? data.initialEmployeeId ?? (data.individuals.length === 1 ? data.individuals[0].id : ""));
  const [dept, setDept] = useState(data.departments[0]?.dept ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const emp = data.individuals.find((e) => e.id === empId);
  const d = data.departments.find((x) => x.dept === dept) ?? data.departments[0];
  const fixed = !!data.fixedEmployeeId;
  const R = data.restricted;

  // Route the learning-path link to the current portal's own path screen (keeps each login in its lane).
  const pathHref = (id: string) =>
    data.portal === "employee" ? "/me_path"
      : data.portal === "manager" ? `/mgr_paths?emp=${id}`
      : data.portal === "department" ? `/dh_paths?emp=${id}`
      : `/paths?emp=${id}`;

  async function patchLine(line: PlanLine, body: Record<string, unknown>) {
    if (!emp) return;
    setBusy(true); setMsg(null);
    const res = await fetch("/api/idp", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ employeeId: emp.id, itemType: line.itemType, itemKey: line.itemKey, itemName: line.name, ...body }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, t: j.error || "Failed" }); return; }
    router.refresh();
  }
  async function share() {
    if (!emp) return;
    setBusy(true); setMsg(null);
    const res = await fetch("/api/idp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "share", employeeId: emp.id }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? { ok: true, t: j.notified ? "Shared — your manager has been notified." : "Shared (your manager has no account to notify)." } : { ok: false, t: j.error || "Failed" });
  }

  const lvl = (l: PlanLine) => R
    ? <>self <b>{l.self != null ? levelWithName(l.self) : "—"}</b> · required <b>{levelWithName(l.required)}</b>{l.requiredDefaulted && <DefaultedBadge what="required level" />}</>
    : <>current <b>{levelWithName(l.current)}</b> → required <b>{levelWithName(l.required)}</b>{l.requiredDefaulted && <DefaultedBadge what="required level" />}</>;
  const gapCell = (l: PlanLine) => (R ? <GapBandChip gap={l.gap} /> : <>gap <GapValue gap={l.gap} /></>);

  const picker = (
    <select value={empId} onChange={(e) => setEmpId(e.target.value)} style={{ marginLeft: "auto", fontFamily: "inherit", fontSize: 12.5, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer" }}>
      {!emp && <option value="" disabled>Select an employee…</option>}
      {data.individuals.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
  );

  function statusCell(x: PlanLine) {
    if (data.canEditStatus) {
      return (
        <div>
          <select className="stsel" disabled={busy} value={x.status} onChange={(e) => patchLine(x, { status: e.target.value })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          {x.proposedStatus && (
            <div style={{ fontSize: 10.5, color: "var(--brass-700)", marginTop: 4 }}>Proposed: {x.proposedStatus}{" "}
              <button className="expandbtn" style={{ marginLeft: 0, fontSize: 10.5 }} onClick={() => patchLine(x, { proposal: "accept" })}>Accept</button>{" · "}
              <button className="expandbtn" style={{ marginLeft: 0, fontSize: 10.5, color: "var(--muted)" }} onClick={() => patchLine(x, { proposal: "reject" })}>Reject</button>
            </div>
          )}
        </div>
      );
    }
    if (data.canProposeStatus) {
      return (
        <div>
          <span style={{ fontSize: 12, fontWeight: 600 }}>{x.status}</span>
          <select className="stsel" style={{ display: "block", marginTop: 4 }} disabled={busy} value={x.proposedStatus ?? ""} onChange={(e) => e.target.value && patchLine(x, { proposedStatus: e.target.value })}>
            <option value="">Propose status…</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          {x.proposedStatus && <div style={{ fontSize: 10.5, color: "var(--brass-700)", marginTop: 3 }}>pending manager</div>}
        </div>
      );
    }
    return <span style={{ fontSize: 12, fontWeight: 600 }}>{x.status}</span>;
  }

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
    const items = emp.active;
    const deferred = emp.deferred;
    const done = items.filter((x) => x.status === "Done").length;
    const inprog = items.filter((x) => x.status === "In progress").length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    const initials = emp.name.split(" ").map((w) => w[0]).join("").replace(".", "").slice(0, 2);
    const isOwner = !!data.viewerEmployeeId && data.viewerEmployeeId === emp.id;
    return (
      <>
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="planhdr">
            <div className="ava">{initials}</div>
            <div><div style={{ fontWeight: 600, fontSize: 15 }}>{emp.name}</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{emp.role} · {emp.dept} · {emp.level}{emp.manager ? ` · reports to ${emp.manager}` : " · no manager"}</div></div>
            {fixed ? <div style={{ marginLeft: "auto" }} /> : picker}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 14, fontSize: 12.5, color: "var(--muted)", flexWrap: "wrap" }}>
            <span><b style={{ color: "var(--ink)", fontSize: 15 }}>{items.length}</b> active priorities <span style={{ color: "var(--muted-2)" }}>of {items.length + deferred.length} gaps</span></span>
            <span>{inprog} in progress</span>
            <span>{done} completed</span>
            <div style={{ flex: 1, minWidth: 80, maxWidth: 240, height: 6, borderRadius: 4, background: "#eef1ee", overflow: "hidden" }}><i style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--pine)" }} /></div>
            <span><b style={{ color: "var(--ink)" }}>{pct}%</b> progress</span>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <a className="btn ghost" href={`/api/idp/export?employeeId=${emp.id}`}>Export plan</a>
            {isOwner && <button className="btn ghost" disabled={busy || !emp.managerId} title={emp.managerId ? "" : "You have no reporting manager"} onClick={share}>Share with manager</button>}
            <Link className="btn ghost" href={pathHref(emp.id)}>Learning path ›</Link>
          </div>
          {msg && <div style={{ fontSize: 12, marginTop: 8, color: msg.ok ? "var(--pine)" : "var(--g-hi)" }}>{msg.t}</div>}
        </div>

        <div className="card pad0" style={{ marginBottom: 16 }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>Development plan — top {data.cap} priorities</h3>{!data.canEditStatus && <p style={{ color: "var(--muted)", fontSize: 12, margin: "2px 0 0" }}>{data.canProposeStatus ? "Your manager updates line status; you may propose a status." : "Line status is updated by the employee’s manager."}</p>}</div>
          <div className="actionrow" style={{ borderBottom: "2px solid var(--line)", fontSize: 11, fontWeight: 700, color: "var(--muted)" }}><div>Focus area</div><div>Recommended action</div><div>Target</div><div>Priority</div><div>Status</div></div>
          {items.map((x) => (
            <div className="actionrow" key={x.itemType + x.itemKey}>
              <div><div style={{ fontWeight: 600 }}>{x.name} <span className={`kindtag ${x.itemType}`}>{x.itemType}</span></div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{lvl(x)} · {gapCell(x)}</div></div>
              <div>{data.canEditStatus
                ? <select className="stsel" disabled={busy} value={x.action} onChange={(e) => patchLine(x, { action: e.target.value })}>{[...new Set([x.action, ...INTERVENTIONS])].map((o) => <option key={o}>{o}</option>)}</select>
                : <span className="akind">{x.action}</span>}
                {x.action !== x.defaultAction && <div style={{ fontSize: 10, color: "var(--muted-2)", marginTop: 2 }}>edited (default {x.defaultAction})</div>}</div>
              <div>{data.canEditStatus
                ? <select className="stsel" disabled={busy} value={x.quarter} onChange={(e) => patchLine(x, { quarter: e.target.value })}>{QUARTERS.map((q) => <option key={q}>{q}</option>)}</select>
                : <span className="bandpill">{x.quarter}</span>}</div>
              <div><span className={`sev ${x.bandCls}`}>{x.band}</span></div>
              <div>{statusCell(x)}</div>
            </div>
          ))}
        </div>

        {deferred.length > 0 && (
          <div className="card pad0">
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-2)" }}><h3 style={{ fontSize: 14 }}>Deferred watch list <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>— {deferred.length} lower-priority gaps, carried to a later cycle or self-directed, never dropped</span></h3></div>
            <table><thead><tr><th>Focus area</th><th>{R ? "Self → required" : "Current → required"}</th><th>Gap</th><th>Priority</th></tr></thead>
              <tbody>{deferred.map((x) => (
                <tr key={x.itemType + x.itemKey}><td style={{ fontWeight: 600 }}>{x.name} <span className={`kindtag ${x.itemType}`}>{x.itemType}</span></td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{R ? (x.self != null ? levelWithName(x.self) : "—") : levelWithName(x.current)} → {levelWithName(x.required)}{x.requiredDefaulted && <DefaultedBadge what="required level" />}</td><td>{R ? <GapBandChip gap={x.gap} /> : <GapValue gap={x.gap} />}</td><td><span className={`sev ${x.bandCls}`}>{x.band}</span></td></tr>
              ))}</tbody></table>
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
                <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13 }}>{s.name} <span className={`kindtag ${s.kind}`}>{s.kind}</span>{s.prerequisiteOrder != null && <> <span className="pre">builds on step {s.prerequisiteOrder}</span></>}</div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{R || s.current < 0 ? <>to L{s.required}</> : <>{levelWithName(s.current)} → L{s.required}</>} · {s.mode}</div></div>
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
            <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>{d.dept}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{d.headcount} people · shared needs deduplicated into cohorts · aggregate priority = gap × criticality weight × headcount</p></div>
            <table><thead><tr><th>Shared need</th><th>People with the gap</th><th>Average gap</th><th>Aggregate priority</th><th>Criticality</th></tr></thead>
              <tbody>{d.needs.map((n, i) => (
                <tr key={i}><td style={{ fontWeight: 600 }}>{n.name} <span className={`kindtag ${n.kind}`}>{n.kind}</span></td><td>{n.people}</td><td><GapValue gap={n.avgGap} /></td><td>{n.priority.toFixed(1)}</td><td><span className="crit" style={n.criticality !== "C1" ? greyCrit : {}}>{n.criticality}</span>{n.criticalityDefaulted && <DefaultedBadge what="criticality" />}</td></tr>
              ))}</tbody></table>
          </div>
        </>
      )}

      {level === "Organisation" && (
        <div className="card pad0">
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div><h3>{data.orgName}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{data.organisation.total} people · {data.organisation.programmes.length} TNI programmes, ranked by priority</p></div>
            <Link className="btn ghost" href="/tni">Open TNI ›</Link>
          </div>
          {data.organisation.programmes.length === 0 ? <div style={{ padding: 20, color: "var(--muted)" }}>Generate programmes in TNI to populate the organisation plan.</div> :
            <table><thead><tr><th>Rank</th><th>Programme</th><th>Domain</th><th>People</th><th>Priority</th><th>Criticality</th></tr></thead>
              <tbody>{data.organisation.programmes.map((p) => (
                <tr key={p.rank}><td>#{p.rank}</td><td style={{ fontWeight: 600 }}><Link href="/tni" style={{ color: "inherit" }}>{p.name}</Link></td><td>{p.domain ?? "—"}</td><td>{p.headcount}</td><td>{p.priority.toFixed(1)}</td><td><span className="crit" style={p.criticality !== "C1" ? greyCrit : {}}>{p.criticality}</span>{p.criticalityDefaulted && <DefaultedBadge what="criticality" />}</td></tr>
              ))}</tbody></table>}
        </div>
      )}
    </>
  );
}
