"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export interface CalendarData {
  hasPlan: boolean;
  programmeCount: number;
  status: "draft" | "locked";
  version: string;
  constraintsDone: boolean;
  lockedByName: string | null;
  lockedAt: string | null;
  blackouts: { start: string; end: string; label: string }[];
  cycleStartMonth: number; // year*12+month of the cycle start
  canModify: boolean;
  canLock: boolean;
  events: { id: string; name: string; cohort: string | null; department: string | null; headcount: number; deliveryMode: string; start: string; end: string; facilitator: string | null; location: string | null; criticality: string; status: string }[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function monthLabels(startMonth: number): string[] {
  return Array.from({ length: 12 }, (_, i) => MONTHS[(startMonth + i) % 12]);
}
function evColor(crit: string): string { return crit === "C1" ? "var(--g-hi)" : crit === "C2" ? "var(--brass)" : "var(--pine)"; }
function fmtD(iso: string): string { return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }); }

export function CalendarClient({ data }: { data: CalendarData }) {
  const router = useRouter();
  const [view, setView] = useState<"board" | "month" | "gantt">("board");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [showConstraints, setShowConstraints] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [blackouts, setBlackouts] = useState(data.blackouts);
  const locked = data.status === "locked";

  async function call(body: Record<string, unknown>) {
    setBusy(true); setErr(null); setMsg(null);
    const res = await fetch("/api/calendar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Failed"); return false; }
    router.refresh();
    return true;
  }
  async function exportFile(format: string) {
    if (format === "lms") {
      setBusy(true); setErr(null); setMsg(null);
      const res = await fetch(`/api/calendar/export?format=lms`);
      const d = await res.json();
      setBusy(false);
      if (!res.ok) { setErr(d.error || "Failed"); return; }
      setMsg(d.message);
      return;
    }
    window.open(`/api/calendar/export?format=${format}`, "_blank");
  }

  if (!data.hasPlan) {
    return (
      <>
        <div className="ph"><div><h1 className="serif">Training Calendar</h1><p>The locked roadmap scheduled to real dates — draft, constrained, then locked. The cycle ends here.</p></div></div>
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>No calendar drafted yet</div>
          <div>{data.programmeCount > 0 ? "Generate a draft calendar from the prioritised programmes, then add constraints and lock it." : "Generate programmes in TNI first."}</div>
          {data.canModify && data.programmeCount > 0 && <button className="btn" style={{ marginTop: 10 }} disabled={busy} onClick={() => call({ action: "generate" })}>{busy ? "Scheduling…" : "Generate draft calendar"}</button>}
          {err && <div className="login-error" style={{ marginTop: 10 }}>{err}</div>}
        </div>
      </>
    );
  }

  const labels = monthLabels(data.cycleStartMonth % 12);
  const monthPos = (iso: string) => {
    const d = new Date(iso);
    const idx = d.getFullYear() * 12 + d.getMonth() - data.cycleStartMonth + d.getDate() / 31;
    return Math.max(0, Math.min(12, idx)) / 12 * 100;
  };
  const selEvent = data.events.find((e) => e.id === sel);

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">Training Calendar</h1><p>The locked roadmap scheduled to real dates. Sessions inherit programme, cohort and dates; blackout windows are blocked.</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {locked && <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{data.lockedByName} · {data.lockedAt} · {data.version}</span>}
          <span className={`chip ${locked ? "" : "brass"}`}>{locked ? "Locked" : "Draft"}</span>
          <button className="btn ghost" disabled={busy} onClick={() => exportFile("csv")}>Export CSV</button>
          <button className="btn ghost" disabled={busy} onClick={() => exportFile("ical")}>iCal</button>
          <button className="btn ghost" disabled={busy || !locked} title={locked ? "" : "Locked calendars only"} onClick={() => exportFile("lms")}>LMS sync</button>
          {data.canModify && !locked && <button className="btn ghost" disabled={busy} onClick={() => call({ action: "generate" })}>Re-flow</button>}
          {data.canLock && (locked ? <button className="btn ghost" disabled={busy} onClick={() => call({ action: "unlock" })}>Unlock</button> : <button className="btn" disabled={busy} onClick={() => call({ action: "lock" })}>Approve &amp; lock</button>)}
        </div>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      {msg && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {msg}</span></div>}
      {!data.constraintsDone && !locked && <div className="anchornote" style={{ background: "var(--brass-050)", borderColor: "#e8d6ad" }}><div><b>Constraints step incomplete.</b> Add trainer/blackout constraints before locking — the calendar cannot be locked until the constraints step is complete (BRD §11.5).</div></div>}

      {/* Constraints */}
      {data.canModify && !locked && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Constraints {data.constraintsDone && <span className="livebadge" style={{ marginLeft: 8 }}>✓ set</span>}</h3><button className="expandbtn" onClick={() => setShowConstraints(!showConstraints)}>{showConstraints ? "Hide" : "Edit"}</button></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 0" }}>Business blackout windows re-flow the draft. Sessions won&apos;t start inside a blackout.</p>
          {showConstraints && (
            <div style={{ marginTop: 12 }}>
              {blackouts.map((b, i) => (
                <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
                  <input type="date" value={b.start} onChange={(e) => setBlackouts((bs) => bs.map((x, k) => k === i ? { ...x, start: e.target.value } : x))} style={inp} />
                  <span style={{ color: "var(--muted)" }}>to</span>
                  <input type="date" value={b.end} onChange={(e) => setBlackouts((bs) => bs.map((x, k) => k === i ? { ...x, end: e.target.value } : x))} style={inp} />
                  <input placeholder="Label (e.g. Peak season)" value={b.label} onChange={(e) => setBlackouts((bs) => bs.map((x, k) => k === i ? { ...x, label: e.target.value } : x))} style={{ ...inp, flex: 1 }} />
                  <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => setBlackouts((bs) => bs.filter((_, k) => k !== i))}>Remove</button>
                </div>
              ))}
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setBlackouts((bs) => [...bs, { start: "", end: "", label: "" }])}>+ Add blackout window</button>
                <button className="btn" style={{ padding: "6px 12px", marginLeft: "auto" }} disabled={busy} onClick={() => call({ action: "constraints", blackouts: blackouts.filter((b) => b.start && b.end) })}>Save constraints &amp; re-flow</button>
              </div>
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{data.events.length} sessions</span>
        <div className="toggle" style={{ marginLeft: "auto" }}><button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Quarter board</button><button className={view === "month" ? "on" : ""} onClick={() => setView("month")}>Month calendar</button><button className={view === "gantt" ? "on" : ""} onClick={() => setView("gantt")}>Gantt</button></div>
      </div>

      {view === "gantt" ? (
        <div className="card pad0" style={{ overflow: "hidden" }}>
          {/* month header */}
          <div style={{ display: "grid", gridTemplateColumns: "220px repeat(12,1fr)", borderBottom: "1px solid var(--line)", background: "#fafbfa" }}>
            <div style={{ padding: "10px 14px", fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>Session</div>
            {labels.map((m, i) => <div key={i} style={{ padding: "10px 0", textAlign: "center", fontSize: 11, color: "var(--muted)", borderLeft: "1px solid var(--line-2)" }}>{m}</div>)}
          </div>
          {data.events.map((ev) => {
            const l = monthPos(ev.start), w = Math.max(3, monthPos(ev.end) - l);
            const cancelled = ev.status === "Cancelled", susp = ev.status === "Suspended";
            const bg = cancelled ? "#c3ccc6" : susp ? "var(--brass)" : evColor(ev.criticality);
            return (
              <div key={ev.id} style={{ display: "grid", gridTemplateColumns: "220px 1fr", borderBottom: "1px solid var(--line-2)", alignItems: "center", minHeight: 44 }}>
                <div style={{ padding: "8px 14px", fontSize: 12.5, fontWeight: 600, opacity: cancelled ? 0.6 : 1 }}>{ev.name}<div style={{ fontSize: 10.5, color: "var(--muted-2)", fontWeight: 500 }}>{ev.department} · {ev.headcount}</div></div>
                <div style={{ position: "relative", height: 44 }}>
                  {/* month gridlines */}
                  {labels.map((_, i) => <div key={i} style={{ position: "absolute", left: `${i / 12 * 100}%`, top: 0, bottom: 0, width: 1, background: "var(--line-2)" }} />)}
                  {/* blackout bands */}
                  {data.blackouts.map((b, i) => b.start && b.end ? <div key={"b" + i} title={b.label} style={{ position: "absolute", left: `${monthPos(b.start)}%`, width: `${Math.max(1, monthPos(b.end) - monthPos(b.start))}%`, top: 0, bottom: 0, background: "rgba(180,71,46,.08)", borderLeft: "1px dashed #e0b3a6", borderRight: "1px dashed #e0b3a6" }} /> : null)}
                  <div onClick={() => setSel(ev.id)} title={`${ev.name} · ${ev.cohort} · ${fmtD(ev.start)}–${fmtD(ev.end)}${ev.status !== "Scheduled" ? " · " + ev.status : ""}`}
                    style={{ position: "absolute", left: `${l}%`, width: `${w}%`, top: 8, height: 26, background: bg, borderRadius: 7, display: "flex", alignItems: "center", padding: "0 8px", fontSize: 10.5, fontWeight: 700, color: "#fff", cursor: "pointer", overflow: "hidden", whiteSpace: "nowrap", opacity: cancelled ? 0.7 : 1, textDecoration: cancelled ? "line-through" : "none" }}>
                    {ev.headcount}{ev.status !== "Scheduled" ? ` · ${ev.status}` : ""}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : view === "board" ? (
        <QuarterBoard data={data} onOpen={setSel} />
      ) : (
        <MonthWall data={data} onOpen={setSel} />
      )}

      {selEvent && (
        <SessionDetail ev={selEvent} locked={locked} canModify={data.canModify} busy={busy} onClose={() => setSel(null)} onCall={call} />
      )}
    </>
  );
}

// ---- Quarter board / month calendar (prototype v2.0 vCalBoard / vCalWall) ----
type Ev = CalendarData["events"][number];
const HATCH = "repeating-linear-gradient(45deg,#fbeee9,#fbeee9 9px,#f7e4de 9px,#f7e4de 18px)";
/** Month offset (0..11) of a date within the cycle. */
function cycleMonth(iso: string, cycleStartMonth: number): number {
  const d = new Date(iso);
  return Math.max(0, Math.min(11, d.getFullYear() * 12 + d.getMonth() - cycleStartMonth));
}
function monthRange(cycleStartMonth: number, m0: number, m1: number): [Date, Date] {
  const abs0 = cycleStartMonth + m0, abs1 = cycleStartMonth + m1;
  return [new Date(Math.floor(abs0 / 12), abs0 % 12, 1), new Date(Math.floor(abs1 / 12), (abs1 % 12) + 1, 0)];
}
function blackoutIn(data: CalendarData, m0: number, m1: number): boolean {
  const [s, e] = monthRange(data.cycleStartMonth, m0, m1);
  return data.blackouts.some((b) => b.start && b.end && new Date(b.start) <= e && new Date(b.end) >= s);
}

function QuarterBoard({ data, onOpen }: { data: CalendarData; onOpen: (id: string) => void }) {
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12 }}>
        {[0, 1, 2, 3].map((qi) => {
          const evs = data.events.filter((ev) => Math.floor(cycleMonth(ev.start, data.cycleStartMonth) / 3) === qi);
          const blk = !evs.length && blackoutIn(data, qi * 3, qi * 3 + 2);
          const year = monthRange(data.cycleStartMonth, qi * 3, qi * 3)[0].getFullYear();
          return (
            <div key={qi} style={{ border: `1px solid ${blk ? "#eccdc3" : "var(--line)"}`, borderRadius: 12, padding: 12, minHeight: 130, background: blk ? HATCH : "#fff" }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 10 }}>
                <span style={{ fontWeight: 700, fontSize: 13 }}>Q{qi + 1} · {year}</span>
                {blk ? <span className="chip brass">blackout</span> : <span style={{ fontSize: 10.5, color: "var(--muted-2)", fontWeight: 600 }}>{evs.length} session{evs.length !== 1 ? "s" : ""}</span>}
              </div>
              {evs.length ? evs.map((ev) => <BoardCard key={ev.id} ev={ev} onOpen={onOpen} />)
                : <div style={{ fontSize: 11, color: "var(--muted-2)", textAlign: "center", padding: 16 }}>{blk ? "Blocked — no training" : "No sessions"}</div>}
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 14 }}>Grouped by quarter; each card is a scheduled session. Click a card to view or modify it.</div>
    </>
  );
}

function BoardCard({ ev, onOpen }: { ev: Ev; onOpen: (id: string) => void }) {
  const col = evColor(ev.criticality);
  return (
    <div onClick={() => onOpen(ev.id)} style={{ border: "1px solid var(--line-2)", borderLeft: `3px solid ${col}`, background: "#fbfcfb", borderRadius: 8, padding: "9px 11px", marginBottom: 8, cursor: "pointer", opacity: ev.status === "Cancelled" ? 0.6 : 1 }}>
      <div style={{ fontWeight: 600, fontSize: 12, lineHeight: 1.25, textDecoration: ev.status === "Cancelled" ? "line-through" : "none" }}>{ev.name}</div>
      <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2 }}>{ev.cohort}{ev.department && ev.department !== ev.cohort ? ` · ${ev.department}` : ""}</div>
      <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 4 }}><b style={{ color: col }}>{ev.headcount} people</b> · {fmtD(ev.start)}–{fmtD(ev.end)}{ev.status !== "Scheduled" ? ` · ${ev.status}` : ""}</div>
    </div>
  );
}

function MonthWall({ data, onOpen }: { data: CalendarData; onOpen: (id: string) => void }) {
  const labels = monthLabels(data.cycleStartMonth % 12);
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 10 }}>
        {labels.map((mn, m) => {
          const evs = data.events.filter((ev) => cycleMonth(ev.start, data.cycleStartMonth) === m);
          const blk = !evs.length && blackoutIn(data, m, m);
          const ppl = evs.filter((e) => e.status === "Scheduled").reduce((a, e) => a + e.headcount, 0);
          return (
            <div key={m} style={{ border: `1px solid ${blk ? "#eccdc3" : "var(--line)"}`, borderRadius: 10, padding: "11px 12px", minHeight: 104, background: blk ? HATCH : "#fff" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 13 }}>{mn}</span>
                {evs.length ? <small style={{ fontSize: 10, color: "var(--muted-2)", fontWeight: 600 }}>{ppl} ppl</small> : blk ? <small style={{ fontSize: 10, color: "var(--muted-2)", fontWeight: 600 }}>blackout</small> : null}
              </div>
              {evs.length ? evs.map((ev, i) => {
                const col = evColor(ev.criticality);
                return (
                  <div key={ev.id} onClick={() => onOpen(ev.id)} style={{ fontSize: 11, padding: "4px 0", borderTop: i > 0 ? "1px solid var(--line-2)" : undefined, display: "flex", gap: 7, alignItems: "center", cursor: "pointer", opacity: ev.status === "Cancelled" ? 0.6 : 1 }}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", flex: "0 0 auto", background: col }} />
                    <span style={{ flex: 1, fontWeight: 600, lineHeight: 1.2 }}>{ev.name}</span>
                    <span style={{ fontWeight: 700, fontSize: 10.5, color: col }}>{ev.headcount}</span>
                  </div>
                );
              }) : <div style={{ fontSize: 11, color: "var(--muted-2)", textAlign: "center", paddingTop: 16 }}>{blk ? "—" : "No training"}</div>}
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 14 }}>Each month lists the sessions starting in it; number = people. Empty &amp; blackout months are clear. Click a session for detail.</div>
    </>
  );
}

function SessionDetail({ ev, locked, canModify, busy, onClose, onCall }: { ev: CalendarData["events"][number]; locked: boolean; canModify: boolean; busy: boolean; onClose: () => void; onCall: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [start, setStart] = useState(ev.start.slice(0, 10));
  const [end, setEnd] = useState(ev.end.slice(0, 10));
  const [facilitator, setFacilitator] = useState(ev.facilitator ?? "");
  const [location, setLocation] = useState(ev.location ?? "");
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill">
        <div className="dh"><div><div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>SESSION · {ev.criticality}</div><h3>{ev.name}</h3><div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{ev.cohort} · {ev.headcount} people · {ev.deliveryMode} · {ev.status}</div></div><button className="xbtn" onClick={onClose}>×</button></div>
        <div className="db">
          {locked ? <p style={{ color: "var(--muted)" }}>The calendar is locked — sessions are read-only.</p> : canModify ? (
            <>
              <div style={{ display: "grid", gap: 10 }}>
                <label style={lbl}>Start <input type="date" value={start} onChange={(e) => setStart(e.target.value)} style={inp} /></label>
                <label style={lbl}>End <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} style={inp} /></label>
                <label style={lbl}>Facilitator <input value={facilitator} onChange={(e) => setFacilitator(e.target.value)} placeholder="To be assigned" style={inp} /></label>
                <label style={lbl}>Location <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Site TBC" style={inp} /></label>
              </div>
              <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={async () => { if (await onCall({ action: "modifyEvent", eventId: ev.id, start, end, facilitator, location })) onClose(); }}>Save changes</button>

              <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line-2)" }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 8 }}>SESSION STATUS</div>
                <div style={{ display: "flex", gap: 8 }}>
                  {ev.status !== "Scheduled" && <button className="btn ghost" disabled={busy} onClick={async () => { if (await onCall({ action: "statusEvent", eventId: ev.id, status: "Scheduled" })) onClose(); }}>Reinstate</button>}
                  {ev.status === "Scheduled" && <button className="btn ghost" disabled={busy} onClick={async () => { if (await onCall({ action: "statusEvent", eventId: ev.id, status: "Suspended" })) onClose(); }}>Suspend</button>}
                  {ev.status !== "Cancelled" && <button className="btn ghost" style={{ color: "var(--g-hi)", borderColor: "#e8cdc4" }} disabled={busy} onClick={async () => { if (confirm(`Cancel "${ev.name}"?`) && await onCall({ action: "statusEvent", eventId: ev.id, status: "Cancelled" })) onClose(); }}>Cancel</button>}
                </div>
                <p style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>Suspended/cancelled sessions are excluded from the training-load counts and LMS sync.</p>
              </div>
            </>
          ) : <p style={{ color: "var(--muted)" }}>You can view this session but not modify it.</p>}
        </div>
      </div>
    </>
  );
}

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 };
const lbl: React.CSSProperties = { display: "grid", gridTemplateColumns: "110px 1fr", alignItems: "center", gap: 10, fontSize: 12.5, color: "var(--muted)" };
