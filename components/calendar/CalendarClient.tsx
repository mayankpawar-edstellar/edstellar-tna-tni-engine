"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ReasonModal, modal } from "@/components/roadmap/RoadmapClient";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

interface Ev { id: string; programmeId: string | null; name: string; cohort: string | null; cohortIndex: number | null; quarter: string | null; intervention: string | null; department: string | null; headcount: number; deliveryMode: string; start: string; end: string; facilitator: string | null; location: string | null; criticality: string; priority: number; status: string }
export interface CalendarData {
  hasPlan: boolean;
  roadmapLocked: boolean;
  roadmapUnderRevision: boolean;
  status: "draft" | "locked";
  version: string;
  constraintsDone: boolean;
  lockedByName: string | null;
  lockedAt: string | null;
  lastUnlockReason: string | null;
  lmsTarget: string | null;
  lmsSyncedAt: string | null;
  blackouts: { start: string; end: string; label: string }[];
  trainerFrom: string | null;
  quarters: { key: string; start: string; end: string; blocked: boolean; reason: string | null }[];
  cycleStart: string; // YYYY-MM-DD
  loadThreshold: number;
  capacityDays: number;
  canModify: boolean;
  myDept: string | null; // Department Head scope (E/D) — null = organisation-wide
  canAdmin: boolean;
  canLock: boolean;
  roster: string[];
  locations: string[];
  programmeHeadcount: Record<string, number>;
  events: Ev[];
}

const LMS_TARGETS = ["Cornerstone", "SAP SuccessFactors", "Workday Learning", "Moodle", "Docebo", "Other configured connector"];
const CRIT_LEGEND: [string, string][] = [["C1", tx("C1 · Critical")], ["C2", tx("C2 · High")], ["C3", tx("C3 · Medium")], ["C4", tx("C4 · Low")]];
/** Stored session statuses and default facilitator/location values, translated only where shown. */
export const CALENDAR_DISPLAY_LABELS = [tx("Scheduled"), tx("Suspended"), tx("Cancelled"), tx("To be assigned"), tx("Site TBC"), tx("Virtual delivery"), tx("External facilitator"), tx("Other configured connector")] as const;
const HATCH = "repeating-linear-gradient(45deg,#fbeee9,#fbeee9 6px,#f7e4de 6px,#f7e4de 12px)";
function evColor(crit: string): string { return crit === "C1" ? "var(--g-hi)" : crit === "C2" ? "var(--brass)" : crit === "C3" ? "var(--pine)" : "var(--muted-2)"; }
const pd = (s: string) => new Date(s.slice(0, 10) + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addD = (s: string, n: number) => iso(new Date(pd(s).getTime() + n * 86_400_000));
function useFmtD() {
  const tag = useIntlTag();
  return (s: string) => pd(s).toLocaleDateString(tag, { day: "numeric", month: "short", timeZone: "UTC" });
}
const monthName = (s: string, tag: string) => pd(s).toLocaleDateString(tag, { month: "short", timeZone: "UTC" });
/** Monday-first short weekday names; 2024-01-01 was a Monday. */
const weekdayNames = (tag: string) => Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(tag, { weekday: "short", timeZone: "UTC" }));
/** First day of the m-th cycle month (0..11) and its last day. */
function monthBounds(cycleStart: string, m: number): [string, string] {
  const c = pd(cycleStart);
  const a = new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + m, 1));
  const b = new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + m + 1, 0));
  return [iso(a), iso(b)];
}
const overlaps = (e: { start: string; end: string }, a: string, b: string) => e.start <= b && e.end >= a;

export function CalendarClient({ data }: { data: CalendarData }) {
  const router = useRouter();
  const t = useT();
  const [view, setView] = useState<"month" | "gantt" | "board">("month");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [exportFmt, setExportFmt] = useState<"pdf" | "ical" | "xlsx">("pdf");
  const locked = data.status === "locked";

  async function call(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    setBusy(true); setErr(null); setMsg(null);
    const res = await fetch("/api/calendar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || t("Request failed (HTTP {status})", { status: res.status })); return null; }
    router.refresh();
    return d;
  }

  if (!data.hasPlan) {
    return (
      <>
        <div className="ph"><div><h1 className="serif">{t("Training Calendar")}</h1><p>{t("The locked roadmap scheduled to real dates — draft, constrained, then locked. The cycle ends here.")}</p></div></div>
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No calendar drafted yet")}</div>
          <div>{data.roadmapLocked ? t("The roadmap is approved & locked — use Send to calendar on the roadmap to generate the draft calendar.") : t("The draft calendar is generated from the roadmap once the HR Head has approved & locked it and it is sent to the calendar.")}</div>
          <Link className="btn" href="/roadmap" style={{ marginTop: 10 }}>{t("Go to roadmap ›")}</Link>
        </div>
      </>
    );
  }

  const selEvent = data.events.find((e) => e.id === sel);
  const scheduled = data.events.filter((e) => e.status === "Scheduled");

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">{t("Training Calendar")}</h1><p>{t("The locked roadmap scheduled to real dates. Each programme sits inside its roadmap quarter, split into staggered cohort sessions; blackout windows stay clear.")}</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {locked && <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("Approved & locked by {name} · {date} · {version}", { name: data.lockedByName, date: data.lockedAt, version: data.version })}</span>}
          <span className={`chip ${locked ? "" : "brass"}`}>{locked ? t("Locked · {version}", { version: data.version }) : t("Draft · {version}", { version: data.version })}</span>
          {data.canAdmin && !locked && data.roadmapLocked && <button className="btn ghost" disabled={busy} onClick={() => call({ action: "generate" })}>{t("Re-flow from roadmap")}</button>}
          {data.canLock && (locked
            ? <button className="btn ghost" disabled={busy} onClick={() => setUnlockOpen(true)}>{t("Unlock")}</button>
            : <button className="btn" disabled={busy || !data.constraintsDone} title={data.constraintsDone ? "" : t("Complete the constraints step first")} onClick={() => call({ action: "lock" })}>{t("Approve & lock")}</button>)}
        </div>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      {msg && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {msg}</span></div>}
      {data.roadmapUnderRevision && <div className="anchornote" style={{ background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" }}><div><b>{t("Roadmap: Unlocked — under revision.")}</b> {t("This calendar was generated from an earlier locked roadmap; it will be re-generated when the roadmap is re-approved and sent again.")}</div></div>}
      {data.lastUnlockReason && !locked && <div className="anchornote" style={{ background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" }}><div><b>{t("Unlocked — under revision.")}</b> {t("Reason:")} <i>{data.lastUnlockReason}</i>. {t("The next lock creates a new version.")}</div></div>}

      <ConstraintsCard data={data} busy={busy} call={call} />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        {/* File export — any state; Draft = review copy; Scheduled sessions only */}
        <div className="card">
          <div className="cardhead"><h3>{t("Export")}</h3>{!locked && <span className="chip brass">{t("Review copy")}</span>}</div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div className="toggle">
              {([["pdf", tx("PDF")], ["ical", tx("iCal (.ics)")], ["xlsx", tx("Excel (.xlsx)")]] as const).map(([k, l]) => <button key={k} className={exportFmt === k ? "on" : ""} onClick={() => setExportFmt(k)}>{t(l)}</button>)}
            </div>
            <button className="btn ghost" onClick={() => window.open(`/api/calendar/export?format=${exportFmt}`, "_blank")}>{t("Export")}</button>
          </div>
          <p style={{ fontSize: 11.5, color: "var(--muted-2)", margin: "8px 0 0" }}>{t("{n} scheduled sessions — suspended and cancelled sessions are excluded.", { n: scheduled.length })}{!locked && " " + t("Draft exports are marked as review copies.")}</p>
        </div>
        <LmsCard data={data} busy={busy} call={call} setMsg={setMsg} />
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("{n} sessions · {s} scheduled", { n: data.events.length, s: scheduled.length })}</span>
        <span style={{ display: "flex", gap: 10, fontSize: 11.5, color: "var(--muted)" }}>
          {CRIT_LEGEND.map(([k, l]) => <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: evColor(k), display: "inline-block" }} />{t(l)}</span>)}
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: HATCH, border: "1px solid #eccdc3", display: "inline-block" }} />{t("Blackout")}</span>
        </span>
        <div className="toggle" style={{ marginLeft: "auto" }}>
          <button className={view === "month" ? "on" : ""} onClick={() => setView("month")}>{t("Month calendar")}</button>
          <button className={view === "gantt" ? "on" : ""} onClick={() => setView("gantt")}>{t("Gantt")}</button>
          <button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>{t("Quarter board")}</button>
        </div>
      </div>

      {view === "month" ? <MonthGrid data={data} onOpen={setSel} /> : view === "gantt" ? <Gantt data={data} onOpen={setSel} /> : <QuarterBoard data={data} onOpen={setSel} />}

      {selEvent && <SessionDetail key={selEvent.id} ev={selEvent} data={data} locked={locked} busy={busy} onClose={() => setSel(null)} call={call} />}

      {unlockOpen && (
        <ReasonModal title={t("Unlock the training calendar")} body={t("Unlocking returns the calendar to Draft and notifies the Programme Admin and Department Heads. The reason is recorded in the Activity Log, and the next lock creates a new version.")} confirm={t("Unlock")} busy={busy}
          onCancel={() => setUnlockOpen(false)}
          onConfirm={async (reason) => { if (await call({ action: "unlock", reason })) setUnlockOpen(false); }} />
      )}
    </>
  );
}

// ---------------------------------------------------------------- constraints (inherited from the roadmap)
function ConstraintsCard({ data, busy, call }: { data: CalendarData; busy: boolean; call: (b: Record<string, unknown>) => Promise<unknown> }) {
  const t = useT();
  const fmtD = useFmtD();
  const locked = data.status === "locked";
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead">
        <h3>{t("Constraints")} {data.constraintsDone && <span className="livebadge" style={{ marginLeft: 8 }}>{t("✓ complete")}</span>}</h3>
        {!data.constraintsDone && !locked && data.canAdmin && <button className="btn" style={{ padding: "6px 12px" }} disabled={busy} onClick={() => call({ action: "constraints" })}>{t("Confirm constraints")}</button>}
      </div>
      <div style={{ fontSize: 12.5, color: "var(--muted)", display: "grid", gap: 4 }}>
        <div>{t("Inherited from the approved roadmap:")} {data.blackouts.length ? data.blackouts.map((b) => `${b.label} (${fmtD(b.start)} – ${fmtD(b.end)})`).join(" · ") : t("no blackout windows")}{data.trainerFrom ? " · " + t("trainers available from {date}", { date: fmtD(data.trainerFrom) }) : ""}.</div>
        <div>{t("Quarters:")} {data.quarters.map((q) => `${q.key} ${fmtD(q.start)} – ${fmtD(q.end)}${q.blocked ? " " + t("(blocked: {reason})", { reason: q.reason }) : ""}`).join(" · ")}</div>
        <div>{t("Available training days per employee: {n} (configurable default). Blackout or trainer changes are made on the roadmap.", { n: data.capacityDays })}</div>
        {!data.constraintsDone && <div style={{ color: "var(--brass-700)" }}><b>{t("Constraints step incomplete.")}</b> {t("The calendar cannot be locked until the constraints step is complete.")}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- LMS sync (locked only)
function LmsCard({ data, busy, call, setMsg }: { data: CalendarData; busy: boolean; call: (b: Record<string, unknown>) => Promise<Record<string, unknown> | null>; setMsg: (s: string) => void }) {
  const t = useT();
  const locked = data.status === "locked";
  const [target, setTarget] = useState(LMS_TARGETS.includes(data.lmsTarget ?? "") ? (data.lmsTarget as string) : LMS_TARGETS[0]);
  const [connector, setConnector] = useState(LMS_TARGETS.includes(data.lmsTarget ?? "") ? "" : data.lmsTarget ?? "");
  const [preview, setPreview] = useState<{ text: string; system: string } | null>(null);
  return (
    <div className="card">
      <div className="cardhead"><h3>{t("LMS sync")}</h3>{data.lmsSyncedAt && <span className="livebadge">{t("Pushed to {target} · {date}", { target: data.lmsTarget, date: data.lmsSyncedAt })}</span>}</div>
      {!locked ? (
        <>
          <button className="btn ghost" disabled>{t("Push to LMS")}</button>
          <p style={{ fontSize: 12, color: "var(--brass-700)", margin: "8px 0 0", fontWeight: 600 }}>{t("Approve & lock the calendar before pushing to the LMS")}</p>
        </>
      ) : !data.canAdmin ? <p style={{ fontSize: 12, color: "var(--muted)" }}>{t("Only the Programme Admin or HR Head can push the calendar to the LMS.")}</p> : (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <select value={target} onChange={(e) => { setTarget(e.target.value); setPreview(null); }} style={inp}>{LMS_TARGETS.map((x) => <option key={x} value={x}>{t(x)}</option>)}</select>
            {target === "Other configured connector" && <input placeholder={t("Connector name")} value={connector} onChange={(e) => { setConnector(e.target.value); setPreview(null); }} style={inp} />}
            <button className="btn ghost" disabled={busy} onClick={async () => { const d = await call({ action: "lmsPreview", target, connector }); if (d) setPreview({ text: String(d.preview), system: String(d.system) }); }}>{t("Preview")}</button>
          </div>
          {preview && (
            <div style={{ marginTop: 10, padding: "10px 12px", background: "var(--pine-050)", border: "1px solid var(--pine-200)", borderRadius: 8, fontSize: 12.5 }}>
              <b>{preview.text}</b> {t("in {system}.", { system: preview.system })} {t("Each scheduled session maps to an LMS course or class; each cohort member to an enrolment. Suspended and cancelled sessions are excluded.")}
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button className="btn ghost" onClick={() => setPreview(null)}>{t("Back")}</button>
                <button className="btn" disabled={busy} onClick={async () => { const d = await call({ action: "lmsSync", target, connector }); if (d) { setPreview(null); setMsg(String(d.message)); } }}>{t("Confirm push to {system}", { system: preview.system })}</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- month grid (Jan–Dec navigation)
function MonthGrid({ data, onOpen }: { data: CalendarData; onOpen: (id: string) => void }) {
  const t = useT();
  const tag = useIntlTag();
  const fmtD = useFmtD();
  const firstWithSessions = useMemo(() => {
    const first = data.events[0]?.start;
    for (let m = 0; m < 12; m++) { const [a, b] = monthBounds(data.cycleStart, m); if (first && first >= a && first <= b) return m; }
    return 0;
  }, [data.events, data.cycleStart]);
  const [m, setM] = useState(firstWithSessions);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [a, b] = monthBounds(data.cycleStart, m);
  const monthEvents = data.events.filter((e) => overlaps(e, a, b));
  const monthLoad = monthEvents.filter((e) => e.status === "Scheduled").reduce((s, e) => s + e.headcount, 0);
  const overLoad = monthLoad > data.loadThreshold;
  const lead = (pd(a).getUTCDay() + 6) % 7; // Monday-first
  const cells: (string | null)[] = [...Array(lead).fill(null)];
  for (let d = a; d <= b; d = addD(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);
  const blackoutOf = (d: string) => data.blackouts.find((x) => x.start <= d && x.end >= d);
  const labels = Array.from({ length: 12 }, (_, i) => { const [s] = monthBounds(data.cycleStart, i); return monthName(s, tag); });
  const dayEvents = (d: string) => data.events.filter((e) => e.start <= d && e.end >= d);

  return (
    <div className="card">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <button className="expandbtn" disabled={m === 0} onClick={() => { setM(m - 1); setOpenDay(null); }}>‹</button>
        <b style={{ fontSize: 15, minWidth: 130 }}>{pd(a).toLocaleDateString(tag, { month: "short", year: "numeric", timeZone: "UTC" })}</b>
        <button className="expandbtn" disabled={m === 11} onClick={() => { setM(m + 1); setOpenDay(null); }}>›</button>
        <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
          {labels.map((l, i) => <button key={i} onClick={() => { setM(i); setOpenDay(null); }} style={{ fontFamily: "inherit", fontSize: 11, fontWeight: 600, padding: "3px 7px", borderRadius: 6, border: "1px solid var(--line)", background: i === m ? "var(--pine)" : "#fff", color: i === m ? "#fff" : "var(--muted)", cursor: "pointer" }}>{l}</button>)}
        </div>
        <span style={{ marginLeft: "auto", fontSize: 12.5, fontWeight: 700, color: overLoad ? "var(--g-hi)" : "var(--ink)" }}>{t("Monthly total: {n} people", { n: monthLoad })}{overLoad ? " · " + t("above the {n} threshold", { n: data.loadThreshold }) : ""}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4 }}>
        {weekdayNames(tag).map((d, i) => <div key={i} style={{ fontSize: 10.5, fontWeight: 700, color: "var(--muted-2)", textAlign: "center" }}>{d}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={i} />;
          const evs = dayEvents(d);
          const people = evs.filter((e) => e.status === "Scheduled").reduce((s, e) => s + e.headcount, 0);
          const bo = blackoutOf(d);
          return (
            <div key={i} title={bo ? t("Blackout: {label}", { label: bo.label }) : ""} style={{ minHeight: 92, border: "1px solid var(--line-2)", borderRadius: 7, padding: "4px 5px", background: bo ? HATCH : "#fff", display: "flex", flexDirection: "column", gap: 2 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5 }}>
                <span style={{ fontWeight: 700, color: "var(--muted)" }}>{pd(d).getUTCDate()}</span>
                {people > 0 && <span style={{ fontWeight: 700, color: "var(--pine)" }} title={t("People in training")}>{people}</span>}
              </div>
              {bo && evs.length === 0 && <span style={{ fontSize: 9.5, color: "var(--g-hi)", fontWeight: 600 }}>{bo.label}</span>}
              {evs.slice(0, 3).map((e) => <Chip key={e.id} e={e} onOpen={onOpen} />)}
              {evs.length > 3 && <button onClick={() => setOpenDay(openDay === d ? null : d)} style={{ fontFamily: "inherit", fontSize: 10, fontWeight: 700, color: "var(--pine)", background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer" }}>{t("+{n} more", { n: evs.length - 3 })}</button>}
            </div>
          );
        })}
      </div>
      {openDay && (
        <div style={{ marginTop: 12, borderTop: "1px solid var(--line-2)", paddingTop: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>{t("{date} — all sessions", { date: fmtD(openDay) })}</div>
          <div style={{ display: "grid", gap: 4 }}>{dayEvents(openDay).map((e) => <Chip key={e.id} e={e} onOpen={onOpen} wide />)}</div>
        </div>
      )}
      <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 10 }}>{t("Daily number = people in training (Scheduled sessions only). Up to three sessions show per day; click a chip for the session detail. Monthly training load counts Scheduled sessions only and is flagged above {n} people.", { n: data.loadThreshold })}</div>
    </div>
  );
}

function Chip({ e, onOpen, wide }: { e: Ev; onOpen: (id: string) => void; wide?: boolean }) {
  const t = useT();
  const off = e.status !== "Scheduled";
  return (
    <div onClick={() => onOpen(e.id)} title={`${e.name} · ${e.cohort ?? ""} · ${t("{n} people", { n: e.headcount })} · ${t(e.status)}`}
      style={{ fontSize: wide ? 11.5 : 9.5, fontWeight: 600, color: off ? "var(--muted)" : "#fff", background: off ? "#eef1ee" : evColor(e.criticality), borderLeft: off ? `3px solid ${evColor(e.criticality)}` : undefined, borderRadius: 4, padding: wide ? "4px 8px" : "1px 4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", cursor: "pointer", textDecoration: e.status === "Cancelled" ? "line-through" : "none" }}>
      {e.name}{e.cohortIndex ? ` · C${e.cohortIndex}` : ""}{wide ? ` · ${e.cohort} · ${t("{n} people", { n: e.headcount })}${off ? ` · ${t(e.status)}` : ""}` : ""}
    </div>
  );
}

// ---------------------------------------------------------------- department-wise spanning Gantt
function Gantt({ data, onOpen }: { data: CalendarData; onOpen: (id: string) => void }) {
  const t = useT();
  const tag = useIntlTag();
  const fmtD = useFmtD();
  const [c0] = monthBounds(data.cycleStart, 0);
  const [, c1] = monthBounds(data.cycleStart, 11);
  const total = (pd(c1).getTime() - pd(c0).getTime()) / 86_400_000 + 1;
  const pos = (d: string) => Math.max(0, Math.min(100, ((pd(d).getTime() - pd(c0).getTime()) / 86_400_000 / total) * 100));
  const months = Array.from({ length: 12 }, (_, i) => monthBounds(data.cycleStart, i));
  const loads = months.map(([a, b]) => data.events.filter((e) => e.status === "Scheduled" && overlaps(e, a, b)).reduce((s, e) => s + e.headcount, 0));
  const sorted = [...data.events].sort((x, y) => (x.department ?? "").localeCompare(y.department ?? "") || x.start.localeCompare(y.start));
  return (
    <div className="card pad0" style={{ overflow: "hidden" }}>
      <div style={{ display: "grid", gridTemplateColumns: "230px repeat(12,1fr)", borderBottom: "1px solid var(--line)", background: "#fafbfa" }}>
        <div style={{ padding: "10px 14px", fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>{t("Session (by department)")}</div>
        {months.map(([a], i) => <div key={i} style={{ padding: "10px 0", textAlign: "center", fontSize: 11, color: "var(--muted)", borderLeft: "1px solid var(--line-2)" }}>{monthName(a, tag)}</div>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "230px repeat(12,1fr)", borderBottom: "1px solid var(--line)" }}>
        <div style={{ padding: "8px 14px", fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>{t("Monthly training load")}</div>
        {loads.map((l, i) => <div key={i} title={l > data.loadThreshold ? t("Above the {n}-person threshold", { n: data.loadThreshold }) : ""} style={{ padding: "8px 0", textAlign: "center", fontSize: 11, fontWeight: 700, borderLeft: "1px solid var(--line-2)", color: l > data.loadThreshold ? "var(--g-hi)" : "var(--ink)", background: l > data.loadThreshold ? "#fbeee9" : undefined }}>{l || "—"}{l > data.loadThreshold ? " ⚑" : ""}</div>)}
      </div>
      {sorted.map((ev) => {
        const l = pos(ev.start), w = Math.max(1.2, pos(addD(ev.end, 1)) - l);
        const cancelled = ev.status === "Cancelled", susp = ev.status === "Suspended";
        return (
          <div key={ev.id} style={{ display: "grid", gridTemplateColumns: "230px 1fr", borderBottom: "1px solid var(--line-2)", alignItems: "center", minHeight: 44 }}>
            <div style={{ padding: "8px 14px", fontSize: 12.5, fontWeight: 600, opacity: cancelled ? 0.6 : 1 }}>{ev.name}<div style={{ fontSize: 10.5, color: "var(--muted-2)", fontWeight: 500 }}>{ev.department ?? ev.cohort} · {t("cohort {n}", { n: ev.cohortIndex ?? 1 })} · {ev.headcount}</div></div>
            <div style={{ position: "relative", height: 44 }}>
              {months.map((_, i) => <div key={i} style={{ position: "absolute", left: `${(i / 12) * 100}%`, top: 0, bottom: 0, width: 1, background: "var(--line-2)" }} />)}
              {data.blackouts.map((b, i) => <div key={"b" + i} title={b.label} style={{ position: "absolute", left: `${pos(b.start)}%`, width: `${Math.max(0.5, pos(addD(b.end, 1)) - pos(b.start))}%`, top: 0, bottom: 0, background: "rgba(180,71,46,.08)", borderLeft: "1px dashed #e0b3a6", borderRight: "1px dashed #e0b3a6" }} />)}
              <div onClick={() => onOpen(ev.id)} title={`${ev.name} · ${ev.cohort} · ${fmtD(ev.start)}–${fmtD(ev.end)}${ev.status !== "Scheduled" ? " · " + t(ev.status) : ""}`}
                style={{ position: "absolute", left: `${l}%`, width: `${w}%`, top: 8, height: 26, background: cancelled ? "#c3ccc6" : susp ? "repeating-linear-gradient(45deg,#e9dcc0,#e9dcc0 5px,#f4ead4 5px,#f4ead4 10px)" : evColor(ev.criticality), color: susp ? "var(--brass-700)" : "#fff", borderRadius: 7, display: "flex", alignItems: "center", padding: "0 8px", fontSize: 10.5, fontWeight: 700, cursor: "pointer", overflow: "hidden", whiteSpace: "nowrap", opacity: cancelled ? 0.7 : 1, textDecoration: cancelled ? "line-through" : "none" }}>
                {ev.headcount} · {fmtD(ev.start)}{ev.status !== "Scheduled" ? ` · ${t(ev.status)}` : ""}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- quarter board
function QuarterBoard({ data, onOpen }: { data: CalendarData; onOpen: (id: string) => void }) {
  const t = useT();
  const fmtD = useFmtD();
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12 }}>
      {data.quarters.map((q) => {
        const evs = data.events.filter((ev) => (ev.quarter ? ev.quarter === q.key : ev.start >= q.start && ev.start <= q.end));
        return (
          <div key={q.key} style={{ border: `1px solid ${q.blocked ? "#eccdc3" : "var(--line)"}`, borderRadius: 12, padding: 12, minHeight: 130, background: q.blocked ? HATCH : "#fff" }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 10 }}>
              <span style={{ fontWeight: 700, fontSize: 13 }}>{q.key} · {fmtD(q.start)} – {fmtD(q.end)}</span>
              {q.blocked ? <span className="chip brass">{t("blocked")}</span> : <span style={{ fontSize: 10.5, color: "var(--muted-2)", fontWeight: 600 }}>{evs.length === 1 ? t("1 session") : t("{n} sessions", { n: evs.length })}</span>}
            </div>
            {q.blocked && <div style={{ fontSize: 11, color: "var(--g-hi)", fontWeight: 600, marginBottom: 6 }}>{t("Blocked — {reason}", { reason: q.reason })}</div>}
            {evs.map((ev) => {
              const col = evColor(ev.criticality);
              return (
                <div key={ev.id} onClick={() => onOpen(ev.id)} style={{ border: "1px solid var(--line-2)", borderLeft: `3px solid ${col}`, background: "#fbfcfb", borderRadius: 8, padding: "9px 11px", marginBottom: 8, cursor: "pointer", opacity: ev.status === "Cancelled" ? 0.6 : 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 12, lineHeight: 1.25, textDecoration: ev.status === "Cancelled" ? "line-through" : "none" }}>{ev.name}</div>
                  <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2 }}>{t("Cohort {n}", { n: ev.cohortIndex ?? 1 })} · {ev.cohort}</div>
                  <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 4 }}><b style={{ color: col }}>{t("{n} people", { n: ev.headcount })}</b> · {fmtD(ev.start)}–{fmtD(ev.end)}{ev.status !== "Scheduled" ? ` · ${t(ev.status)}` : ""}</div>
                </div>
              );
            })}
            {!evs.length && <div style={{ fontSize: 11, color: "var(--muted-2)", textAlign: "center", padding: 16 }}>{q.blocked ? t("No training") : t("No sessions")}</div>}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- session detail
function SessionDetail({ ev, data, locked, busy, onClose, call }: { ev: Ev; data: CalendarData; locked: boolean; busy: boolean; onClose: () => void; call: (b: Record<string, unknown>) => Promise<unknown> }) {
  const t = useT();
  const fmtD = useFmtD();
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState(ev.start);
  const [end, setEnd] = useState(ev.end);
  const [size, setSize] = useState(String(ev.headcount));
  const [facilitator, setFacilitator] = useState(ev.facilitator || "To be assigned");
  const [location, setLocation] = useState(ev.location || "Site TBC");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const inScope = data.canModify && (!data.myDept || (ev.department ?? "").split(" + ").includes(data.myDept));
  const q = data.quarters.find((x) => x.key === ev.quarter);
  const progTotal = ev.programmeId ? data.programmeHeadcount[ev.programmeId] : undefined;
  const cohortSum = data.events.filter((e) => e.programmeId && e.programmeId === ev.programmeId).reduce((s, e) => s + e.headcount, 0);
  const variance = progTotal != null ? cohortSum - progTotal : 0;
  const roster = data.roster.includes(facilitator) ? data.roster : [...data.roster, facilitator];
  const locs = data.locations.includes(location) ? data.locations : [...data.locations, location];
  const allowed: Record<string, [string, string][]> = {
    Scheduled: [["Suspended", tx("Suspend")], ["Cancelled", tx("Cancel")]],
    Suspended: [["Scheduled", tx("Reinstate")], ["Cancelled", tx("Cancel")]],
    Cancelled: [["Scheduled", tx("Reinstate")]],
  };

  async function done() {
    const n = Number(size);
    if (!Number.isInteger(n) || n < 1) { setLocalErr(t("Cohort size must be at least 1.")); return; }
    if (q && (start < q.start || end > q.end)) { setLocalErr(t("Sessions of this programme must stay inside its roadmap quarter ({quarter}: {start} to {end}).", { quarter: q.key, start: q.start, end: q.end })); return; }
    const bo = data.blackouts.find((b) => b.start <= end && b.end >= start);
    if (bo) { setLocalErr(t("These dates overlap the blackout window \"{label}\" ({start} to {end}). Choose dates outside it.", { label: bo.label, start: bo.start, end: bo.end })); return; }
    setLocalErr(null);
    if (await call({ action: "modifyEvent", eventId: ev.id, start, end, headcount: n, facilitator, location })) setEditing(false);
  }
  async function setStatus(status: string) {
    if (await call({ action: "statusEvent", eventId: ev.id, status })) { setConfirmCancel(false); }
  }

  const row = (k: string, v: React.ReactNode) => <div style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 10, fontSize: 12.5, padding: "6px 0", borderBottom: "1px solid var(--line-2)" }}><span style={{ color: "var(--muted)" }}>{k}</span><span>{v}</span></div>;

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill">
        <div className="dh"><div><div style={{ fontSize: 11, color: evColor(ev.criticality), fontWeight: 700 }}>{t("SESSION")} · {ev.criticality} · {t(ev.status).toUpperCase()}</div><h3>{ev.name}</h3><div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{t("Cohort {n}", { n: ev.cohortIndex ?? 1 })} · {ev.quarter ?? ""} · {ev.deliveryMode}</div></div><button className="xbtn" onClick={onClose}>×</button></div>
        <div className="db">
          {!editing ? (
            <>
              {row(t("Cohort"), `${ev.cohortIndex ? t("Cohort {n}", { n: ev.cohortIndex }) + " · " : ""}${ev.cohort ?? "—"}`)}
              {row(t("Participants"), ev.headcount)}
              {row(t("Dates"), `${fmtD(ev.start)} – ${fmtD(ev.end)} ${pd(ev.end).getUTCFullYear()}`)}
              {row(t("Department"), ev.department ?? t("All departments"))}
              {row(t("Intervention"), ev.intervention ?? ev.deliveryMode)}
              {row(t("Facilitator"), t(ev.facilitator || "To be assigned"))}
              {row(t("Location"), t(ev.location || "Site TBC"))}
              {q && row(t("Roadmap quarter"), `${q.key} · ${fmtD(q.start)} – ${fmtD(q.end)}`)}
              {variance !== 0 && <div className="anchornote" style={{ marginTop: 10, background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" }}>{t("Cohort sizes total {sum} against the programme headcount of {total} — variance {variance}.", { sum: cohortSum, total: progTotal, variance: (variance > 0 ? "+" : "") + variance })}</div>}
              {inScope && !locked && <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing(true)}>{t("Modify")}</button>}
            </>
          ) : (
            <>
              <div style={{ display: "grid", gap: 10 }}>
                <label style={lbl}>{t("Start")} <input type="date" value={start} min={q?.start} max={q?.end} onChange={(e) => setStart(e.target.value)} style={inp} /></label>
                <label style={lbl}>{t("End")} <input type="date" value={end} min={q?.start} max={q?.end} onChange={(e) => setEnd(e.target.value)} style={inp} /></label>
                <label style={lbl}>{t("Cohort size")} <input type="number" min={1} value={size} onChange={(e) => setSize(e.target.value)} style={inp} /></label>
                <label style={lbl}>{t("Facilitator")} <select value={facilitator} onChange={(e) => setFacilitator(e.target.value)} style={inp}>{roster.map((r) => <option key={r} value={r}>{t(r)}</option>)}</select></label>
                <label style={lbl}>{t("Location")} <select value={location} onChange={(e) => setLocation(e.target.value)} style={inp}>{locs.map((r) => <option key={r} value={r}>{t(r)}</option>)}</select></label>
              </div>
              {q && <p style={{ fontSize: 11.5, color: "var(--muted-2)", margin: "8px 0 0" }}>{t("Must stay inside {quarter} ({start} – {end}) and outside blackout windows.", { quarter: q.key, start: fmtD(q.start), end: fmtD(q.end) })}</p>}
              {localErr && <div className="login-error" style={{ marginTop: 10 }}>{localErr}</div>}
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button className="btn ghost" onClick={() => { setEditing(false); setLocalErr(null); }}>{t("Discard")}</button>
                <button className="btn" disabled={busy} onClick={done}>{t("Done")}</button>
              </div>
            </>
          )}

          <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line-2)" }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 8 }}>{t("SESSION STATUS")} · {t(ev.status)}</div>
            {inScope ? (
              <>
                <div style={{ display: "flex", gap: 8 }}>
                  {(allowed[ev.status] ?? []).map(([to, label]) => (
                    <button key={to} className="btn ghost" disabled={busy || locked} style={to === "Cancelled" ? { color: "var(--g-hi)", borderColor: "#e8cdc4" } : undefined}
                      onClick={() => (to === "Cancelled" ? setConfirmCancel(true) : setStatus(to))}>{t(label)}</button>
                  ))}
                </div>
                {locked && <p style={{ fontSize: 12, color: "var(--brass-700)", fontWeight: 600, marginTop: 8 }}>{t("Unlock the calendar to change its status")}</p>}
              </>
            ) : <p style={{ fontSize: 12, color: "var(--muted)" }}>{t("You can view this session but not change it.")}</p>}
            <p style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>{t("Suspended and cancelled sessions are excluded from the training-load counts, exports and the LMS sync.")}</p>
          </div>
        </div>
      </div>

      {confirmCancel && (
        <>
          <div className="scrim" style={{ zIndex: 50 }} onClick={() => setConfirmCancel(false)} />
          <div role="dialog" aria-modal="true" style={modal}>
            <h3 style={{ margin: "0 0 6px" }}>{t("Cancel this session?")}</h3>
            <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>{t("{name} — cohort {n} ({cohort}), {start} – {end}.", { name: ev.name, n: ev.cohortIndex ?? 1, cohort: ev.cohort, start: fmtD(ev.start), end: fmtD(ev.end) })} <b>{ev.headcount === 1 ? t("1 participant affected.") : t("{n} participants affected.", { n: ev.headcount })}</b> {t("The facilitator, the cohort participants and the Programme Admin are notified. A cancelled session can be reinstated while the calendar is unlocked.")}</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
              <button className="btn ghost" onClick={() => setConfirmCancel(false)}>{t("Keep session")}</button>
              <button className="btn" style={{ background: "var(--g-hi)", borderColor: "var(--g-hi)" }} disabled={busy} onClick={() => setStatus("Cancelled")}>{t("Yes, cancel")}</button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 7, outline: 0, background: "#fff" };
const lbl: React.CSSProperties = { display: "grid", gridTemplateColumns: "110px 1fr", alignItems: "center", gap: 10, fontSize: 12.5, color: "var(--muted)" };
