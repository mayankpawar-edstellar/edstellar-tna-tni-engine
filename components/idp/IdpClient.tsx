"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Portal } from "@/lib/constants";
import { INTERVENTIONS, levelWithName } from "@/lib/rules";
import { GapBandChip, GapValue } from "@/components/common/GapUi";
import { DefaultedBadge } from "@/components/tni/Defaulted";
import type { IndividualPlan, PlanLine } from "@/components/idp/planData";
import { useLocalDate } from "@/components/common/LocalDate";
import { useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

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
  /** Step-level controls for HR (null = hidden): completion state of the Development Plans stage. */
  step: { finalisedAt: string | null; tniSent: boolean; people: number } | null;
  departments: { dept: string; headcount: number; needs: { name: string; kind: Kind; people: number; avgGap: number; priority: number; criticality: string; criticalityDefaulted: boolean }[] }[];
  organisation: { total: number; programmes: { rank: number; name: string; domain: string | null; headcount: number; priority: number; criticality: string; criticalityDefaulted: boolean }[] };
}

const STATUSES = [tx("Not started"), tx("In progress"), tx("Done")] as const;
const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];
/** Display labels for the item kind tag (the kind value itself is data). */
const KIND_LABEL: Record<string, string> = { skill: tx("skill"), competency: tx("competency") };
const greyCrit = { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" };

export function IdpClient({ data }: { data: IdpData }) {
  const router = useRouter();
  const t = useT();
  const kindLabel = (k: string) => t(KIND_LABEL[k] ?? k);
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
    if (!res.ok) { setMsg({ ok: false, t: j.error || t("Failed") }); return; }
    router.refresh();
  }
  async function share() {
    if (!emp) return;
    setBusy(true); setMsg(null);
    const res = await fetch("/api/idp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "share", employeeId: emp.id }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? { ok: true, t: j.notified ? t("Shared — your manager has been notified.") : t("Shared (your manager has no account to notify).") } : { ok: false, t: j.error || t("Failed") });
  }

  async function stepAction(action: "generateAll" | "complete" | "reopen") {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/idp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, t: j.error || t("Failed") }); return; }
    if (action === "generateAll") { router.push("/paths"); return; }
    setMsg({ ok: true, t: action === "complete" ? t("Development Plans marked complete ({n} plans).", { n: j.people }) : t("Development Plans reopened.") });
    router.refresh();
  }

  const step = data.step;
  const finalisedText = useLocalDate(step?.finalisedAt);
  const stepBar = step && (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      {step.finalisedAt ? (
        <>
          <span className="chip" title={t("Completed {date}", { date: finalisedText })}>{t("Step complete")}</span>
          <button className="btn ghost" disabled={busy} onClick={() => stepAction("reopen")}>{t("Reopen")}</button>
          <Link className="btn" href="/paths">{t("Go to Learning Paths ›")}</Link>
        </>
      ) : (
        <>
          <button className="btn ghost" disabled={busy || !step.tniSent} title={step.tniSent ? t("Mark this step done without leaving the page") : t("Send the TNI to the roadmap first")} onClick={() => stepAction("complete")}>{t("Mark step complete")}</button>
          <button className="btn" disabled={busy || !step.tniSent} title={step.tniSent ? t("Create plans for all {n} people, complete this step and open Learning Paths", { n: step.people }) : t("Send the TNI to the roadmap first")} onClick={() => stepAction("generateAll")}>{busy ? t("Working…") : t("Create plans for everyone & continue ›")}</button>
        </>
      )}
    </div>
  );

  const lvl = (l: PlanLine) => R
    ? <>{t("self")} <b>{l.self != null ? levelWithName(l.self) : "—"}</b> · {t("required")} <b>{levelWithName(l.required)}</b>{l.requiredDefaulted && <DefaultedBadge what="required level" />}</>
    : <>{t("current")} <b>{levelWithName(l.current)}</b> → {t("required")} <b>{levelWithName(l.required)}</b>{l.requiredDefaulted && <DefaultedBadge what="required level" />}</>;
  const gapCell = (l: PlanLine) => (R ? <GapBandChip gap={l.gap} /> : <>{t("gap")} <GapValue gap={l.gap} /></>);

  const picker = (
    <select value={empId} onChange={(e) => setEmpId(e.target.value)} style={{ marginLeft: "auto", fontFamily: "inherit", fontSize: 12.5, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer" }}>
      {!emp && <option value="" disabled>{t("Select an employee…")}</option>}
      {data.individuals.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
  );

  function statusCell(x: PlanLine) {
    if (data.canEditStatus) {
      return (
        <div>
          <select className="stsel" disabled={busy} value={x.status} onChange={(e) => patchLine(x, { status: e.target.value })}>{STATUSES.map((s) => <option key={s} value={s}>{t(s)}</option>)}</select>
          {x.proposedStatus && (
            <div style={{ fontSize: 10.5, color: "var(--brass-700)", marginTop: 4 }}>{t("Proposed: {status}", { status: t(x.proposedStatus) })}{" "}
              <button className="expandbtn" style={{ marginLeft: 0, fontSize: 10.5 }} onClick={() => patchLine(x, { proposal: "accept" })}>{t("Accept")}</button>{" · "}
              <button className="expandbtn" style={{ marginLeft: 0, fontSize: 10.5, color: "var(--muted)" }} onClick={() => patchLine(x, { proposal: "reject" })}>{t("Reject")}</button>
            </div>
          )}
        </div>
      );
    }
    if (data.canProposeStatus) {
      return (
        <div>
          <span style={{ fontSize: 12, fontWeight: 600 }}>{t(x.status)}</span>
          <select className="stsel" style={{ display: "block", marginTop: 4 }} disabled={busy} value={x.proposedStatus ?? ""} onChange={(e) => e.target.value && patchLine(x, { proposedStatus: e.target.value })}>
            <option value="">{t("Propose status…")}</option>{STATUSES.map((s) => <option key={s} value={s}>{t(s)}</option>)}
          </select>
          {x.proposedStatus && <div style={{ fontSize: 10.5, color: "var(--brass-700)", marginTop: 3 }}>{t("pending manager")}</div>}
        </div>
      );
    }
    return <span style={{ fontSize: 12, fontWeight: 600 }}>{t(x.status)}</span>;
  }

  function individual() {
    if (!emp) {
      return (
        <div className="card"><div className="planhdr">
          <div className="ava" style={{ background: "#eef1ee", color: "var(--muted-2)" }}>?</div>
          <div><div style={{ fontWeight: 600, fontSize: 15 }}>{t("Select an employee")}</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("Choose a person to reveal their development plan.")}</div></div>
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
            <div><div style={{ fontWeight: 600, fontSize: 15 }}>{emp.name}</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{emp.role} · {emp.dept} · {emp.level}{emp.manager ? ` · ${t("reports to {name}", { name: emp.manager })}` : ` · ${t("no manager")}`}</div></div>
            {fixed ? <div style={{ marginLeft: "auto" }} /> : picker}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 14, fontSize: 12.5, color: "var(--muted)", flexWrap: "wrap" }}>
            <span><b style={{ color: "var(--ink)", fontSize: 15 }}>{items.length}</b> {t("active priorities")} <span style={{ color: "var(--muted-2)" }}>{t("of {n} gaps", { n: items.length + deferred.length })}</span></span>
            <span>{t("{n} in progress", { n: inprog })}</span>
            <span>{t("{n} completed", { n: done })}</span>
            <div style={{ flex: 1, minWidth: 80, maxWidth: 240, height: 6, borderRadius: 4, background: "#eef1ee", overflow: "hidden" }}><i style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--pine)" }} /></div>
            <span><b style={{ color: "var(--ink)" }}>{pct}%</b> {t("progress")}</span>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <a className="btn ghost" href={`/api/idp/export?employeeId=${emp.id}`}>{t("Export plan")}</a>
            {isOwner && <button className="btn ghost" disabled={busy || !emp.managerId} title={emp.managerId ? "" : t("You have no reporting manager")} onClick={share}>{t("Share with manager")}</button>}
            <Link className="btn ghost" href={pathHref(emp.id)}>{t("Learning path ›")}</Link>
          </div>
          {msg && <div style={{ fontSize: 12, marginTop: 8, color: msg.ok ? "var(--pine)" : "var(--g-hi)" }}>{msg.t}</div>}
        </div>

        <div className="card pad0" style={{ marginBottom: 16 }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>{t("Development plan — top {n} priorities", { n: data.cap })}</h3>{!data.canEditStatus && <p style={{ color: "var(--muted)", fontSize: 12, margin: "2px 0 0" }}>{data.canProposeStatus ? t("Your manager updates line status; you may propose a status.") : t("Line status is updated by the employee’s manager.")}</p>}</div>
          <div className="actionrow" style={{ borderBottom: "2px solid var(--line)", fontSize: 11, fontWeight: 700, color: "var(--muted)" }}><div>{t("Focus area")}</div><div>{t("Recommended action")}</div><div>{t("Target")}</div><div>{t("Priority")}</div><div>{t("Status")}</div></div>
          {items.map((x) => (
            <div className="actionrow" key={x.itemType + x.itemKey}>
              <div><div style={{ fontWeight: 600 }}>{x.name} <span className={`kindtag ${x.itemType}`}>{kindLabel(x.itemType)}</span></div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{lvl(x)} · {gapCell(x)}</div></div>
              <div>{data.canEditStatus
                ? <select className="stsel" disabled={busy} value={x.action} onChange={(e) => patchLine(x, { action: e.target.value })}>{[...new Set([x.action, ...INTERVENTIONS])].map((o) => <option key={o} value={o}>{t(o)}</option>)}</select>
                : <span className="akind">{t(x.action)}</span>}
                {x.action !== x.defaultAction && <div style={{ fontSize: 10, color: "var(--muted-2)", marginTop: 2 }}>{t("edited (default {action})", { action: t(x.defaultAction) })}</div>}</div>
              <div>{data.canEditStatus
                ? <select className="stsel" disabled={busy} value={x.quarter} onChange={(e) => patchLine(x, { quarter: e.target.value })}>{QUARTERS.map((q) => <option key={q}>{q}</option>)}</select>
                : <span className="bandpill">{x.quarter}</span>}</div>
              <div><span className={`sev ${x.bandCls}`}>{t(x.band)}</span></div>
              <div>{statusCell(x)}</div>
            </div>
          ))}
        </div>

        {deferred.length > 0 && (
          <div className="card pad0">
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-2)" }}><h3 style={{ fontSize: 14 }}>{t("Deferred watch list")} <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>{t("— {n} lower-priority gaps, carried to a later cycle or self-directed, never dropped", { n: deferred.length })}</span></h3></div>
            <table><thead><tr><th>{t("Focus area")}</th><th>{R ? t("Self → required") : t("Current → required")}</th><th>{t("Gap")}</th><th>{t("Priority")}</th></tr></thead>
              <tbody>{deferred.map((x) => (
                <tr key={x.itemType + x.itemKey}><td style={{ fontWeight: 600 }}>{x.name} <span className={`kindtag ${x.itemType}`}>{kindLabel(x.itemType)}</span></td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{R ? (x.self != null ? levelWithName(x.self) : "—") : levelWithName(x.current)} → {levelWithName(x.required)}{x.requiredDefaulted && <DefaultedBadge what="required level" />}</td><td>{R ? <GapBandChip gap={x.gap} /> : <GapValue gap={x.gap} />}</td><td><span className={`sev ${x.bandCls}`}>{t(x.band)}</span></td></tr>
              ))}</tbody></table>
          </div>
        )}

        <div className="card pad0" style={{ marginTop: 16 }}>
          <div style={{ padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--line)" }}>
            <h3>{t("Learning path")} <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12.5 }}>{emp.pathSaved ? t("— the same priorities, sequenced") : t("— the same priorities, sequenced (draft order — generate the full path to pace it)")}</span></h3>
            <Link className="btn ghost" href={pathHref(emp.id)}>{t("Open full path ›")}</Link>
          </div>
          <div style={{ padding: "6px 20px 14px" }}>
            {emp.path.map((s, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: i < emp.path.length - 1 ? "1px solid var(--line-2)" : undefined }}>
                <span style={{ flex: "0 0 24px", width: 24, height: 24, borderRadius: 7, background: "var(--pine-050)", color: "var(--pine)", display: "grid", placeItems: "center", fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: 12 }}>{i + 1}</span>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13 }}>{s.name} <span className={`kindtag ${s.kind}`}>{kindLabel(s.kind)}</span>{s.prerequisiteOrder != null && <> <span className="pre">{t("builds on step {n}", { n: s.prerequisiteOrder })}</span></>}</div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{R || s.current < 0 ? <>{t("to L{n}", { n: s.required })}</> : <>{levelWithName(s.current)} → L{s.required}</>} · {t(s.mode)}</div></div>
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
      <div className="ph"><div><h1 className="serif">{data.title}</h1><p>{t("Individual plans roll up to department, then to the organisation.")}</p></div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {data.levels.length > 1 && (
            <div className="seg">
              {data.levels.map((l) => <button key={l} className={level === l ? "on" : ""} onClick={() => setLevel(l)}>{t(l)}</button>)}
            </div>
          )}
          {stepBar}
        </div>
      </div>
      {step && !step.tniSent && <div style={{ fontSize: 12.5, color: "var(--muted)", margin: "-6px 0 12px" }}>{t("Send the TNI to the roadmap to complete this step.")} <Link href="/tni">{t("Open TNI ›")}</Link></div>}
      {step && msg && !emp && <div style={{ fontSize: 12.5, marginBottom: 12, color: msg.ok ? "var(--pine)" : "var(--g-hi)" }}>{msg.t}</div>}

      {level === "Individual" && individual()}

      {level === "Department" && d && (
        <>
          <div className="filters"><div className="sel"><label>{t("Department")}</label><select value={dept} onChange={(e) => setDept(e.target.value)}>{data.departments.map((x) => <option key={x.dept}>{x.dept}</option>)}</select></div></div>
          <div className="card pad0">
            <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>{d.dept}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{t("{n} people · shared needs deduplicated into cohorts · aggregate priority = gap × criticality weight × headcount", { n: d.headcount })}</p></div>
            <table><thead><tr><th>{t("Shared need")}</th><th>{t("People with the gap")}</th><th>{t("Average gap")}</th><th>{t("Aggregate priority")}</th><th>{t("Criticality")}</th></tr></thead>
              <tbody>{d.needs.map((n, i) => (
                <tr key={i}><td style={{ fontWeight: 600 }}>{n.name} <span className={`kindtag ${n.kind}`}>{kindLabel(n.kind)}</span></td><td>{n.people}</td><td><GapValue gap={n.avgGap} /></td><td>{n.priority.toFixed(1)}</td><td><span className="crit" style={n.criticality !== "C1" ? greyCrit : {}}>{n.criticality}</span>{n.criticalityDefaulted && <DefaultedBadge what="criticality" />}</td></tr>
              ))}</tbody></table>
          </div>
        </>
      )}

      {level === "Organisation" && (
        <div className="card pad0">
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div><h3>{data.orgName}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{t("{n} people · {p} TNI programmes, ranked by priority", { n: data.organisation.total, p: data.organisation.programmes.length })}</p></div>
            <Link className="btn ghost" href="/tni">{t("Open TNI ›")}</Link>
          </div>
          {data.organisation.programmes.length === 0 ? <div style={{ padding: 20, color: "var(--muted)" }}>{t("Generate programmes in TNI to populate the organisation plan.")}</div> :
            <table><thead><tr><th>{t("Rank")}</th><th>{t("Programme")}</th><th>{t("Domain")}</th><th>{t("People")}</th><th>{t("Priority")}</th><th>{t("Criticality")}</th></tr></thead>
              <tbody>{data.organisation.programmes.map((p) => (
                <tr key={p.rank}><td>#{p.rank}</td><td style={{ fontWeight: 600 }}><Link href="/tni" style={{ color: "inherit" }}>{p.name}</Link></td><td>{p.domain ?? "—"}</td><td>{p.headcount}</td><td>{p.priority.toFixed(1)}</td><td><span className="crit" style={p.criticality !== "C1" ? greyCrit : {}}>{p.criticality}</span>{p.criticalityDefaulted && <DefaultedBadge what="criticality" />}</td></tr>
              ))}</tbody></table>}
        </div>
      )}
    </>
  );
}
