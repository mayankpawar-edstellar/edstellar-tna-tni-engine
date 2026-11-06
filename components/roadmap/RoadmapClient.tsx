"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface Prog { id: string; name: string; headcount: number; criticality: string; priority: number; interventionType: string | null; moved: boolean; cost: number | null }
interface Blackout { label: string; start: string; end: string }
interface Constraints { cycleStart: string; cycleEnd: string; blackouts: Blackout[]; trainerFrom: string | null; phasing: "even" | "front" | "back"; capacity: number; maxPerQuarter: number }
type Rates = { formal: number; coaching: number; ojt: number; assessment: number; vendor: number };
interface BudgetLine { id: string; name: string; category: "formal" | "coaching" | "ojt"; headcount: number; departments: string[]; funded: boolean; override: number | null; computed: number; cost: number; quarter: string | null; criticality: string; priority: number }
export interface RoadmapData {
  cycle: string;
  currency: { symbol: string; locale: string };
  state: "draft" | "constrained" | "locked";
  version: string;
  lockedByName: string | null;
  lockedAt: string | null;
  lastUnlockReason: string | null;
  sentToCalendar: boolean;
  calendarLocked: boolean;
  moved: number;
  netNew: number;
  constraints: Constraints;
  defaults: Constraints;
  canEdit: boolean;
  isHr: boolean;
  canBudget: boolean;
  quarters: { key: string; label: string; start: string; end: string; blocked: boolean; reason: string | null; items: Prog[]; release: number | null }[];
  unplaced: Prog[];
  maxPriority: number;
  budget: null | {
    rates: Rates; pot: number; potMin: number; potMax: number; population: number;
    lines: BudgetLine[]; orgWide: { key: string; label: string; rate: number; cost: number }[];
    programmeTotal: number; allocated: number; remaining: number;
    byIntervention: { category: string; cost: number }[]; byDepartment: { department: string; cost: number }[];
  };
}

const RATE_LABELS: Record<keyof Rates, string> = { formal: "Formal training", coaching: "Coaching", ojt: "On-the-job", assessment: "Assessment", vendor: "Vendor / logistics" };
const PHASING_LABEL = { even: "Even", front: "Front-loaded", back: "Back-loaded" } as const;
const STAGES = [["draft", "Draft"], ["constrained", "Constrained"], ["locked", "Approved & locked"]] as const;

export function RoadmapClient({ data }: { data: RoadmapData }) {
  const router = useRouter();
  const [tab, setTab] = useState<"roadmap" | "budget">("roadmap");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const locked = data.state === "locked";
  const applied = data.state !== "draft"; // constraints applied (constrained or locked)
  const openKeys = data.quarters.filter((q) => !q.blocked).map((q) => q.key);
  const all = [...data.quarters.flatMap((q) => q.items), ...data.unplaced];
  const capacity = data.constraints.capacity;

  const nf = new Intl.NumberFormat(data.currency.locale, { maximumFractionDigits: 0 });
  const fmt = (n: number) => data.currency.symbol + nf.format(Math.round(n));
  const cc = (c: string) => (c === "C1" ? "c1" : c === "C2" ? "c2" : "c3");
  const prio = (p: number) => { const r = data.maxPriority ? p / data.maxPriority : 0; return r >= 0.5 ? ["High", "hi"] : r >= 0.2 ? ["Medium", "mod"] : ["Low", "ok"]; };

  async function post(url: string, body: Record<string, unknown>) {
    setBusy(true); setErr(null);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({} as { error?: string }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || `Request failed (HTTP ${res.status})`); return false; }
    router.refresh();
    return true;
  }

  const stageIdx = STAGES.findIndex(([k]) => k === data.state);
  const statusText = locked
    ? `Approved & locked by ${data.lockedByName ?? "HR Head"}${data.lockedAt ? ` · ${data.lockedAt}` : ""} · ${data.version}`
    : data.state === "constrained" ? "Constraints applied — review the quarters, then the HR Head approves & locks"
    : "Draft — auto-sequenced from TNI priority. Apply the constraints to move to Constrained.";

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">Roadmap</h1><p>The {all.length} TNI programmes sequenced across the cycle&apos;s four quarters by priority. Draft, constrained by real dates, then approved &amp; locked. {data.cycle}</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {data.sentToCalendar && <span className="livebadge">✓ Sent to calendar</span>}
          {data.isHr && data.state === "constrained" && <button className="btn" disabled={busy} onClick={() => post("/api/roadmap", { action: "approve" })}>Approve &amp; lock</button>}
          {data.isHr && locked && <button className="btn ghost" disabled={busy} onClick={() => setUnlockOpen(true)}>Unlock</button>}
          {data.sentToCalendar
            ? <Link className="btn" href="/calendar">Go to calendar ›</Link>
            : data.canEdit && <button className="btn" disabled={busy || !locked} title={locked ? "" : "Available once the HR Head has approved & locked the roadmap"} onClick={async () => { if (await post("/api/roadmap", { action: "sendToCalendar" })) router.push("/calendar"); }}>Send to calendar</button>}
        </div>
      </div>

      {/* Status bar: stage + (once locked) approver, date and version */}
      <div className="card" style={{ marginBottom: 16, padding: "14px 18px" }}>
        <div className="stepper" style={{ marginBottom: 10 }}>
          {STAGES.map(([k, label], i) => (
            <span key={k} style={{ display: "contents" }}>
              {i > 0 && <span className={`rule ${i <= stageIdx ? "done" : ""}`} />}
              <span className={`st ${i < stageIdx ? "done" : i === stageIdx ? "on" : ""}`}><span className="sn">{i < stageIdx || (locked && i === stageIdx) ? "✓" : i + 1}</span><span className="sl">{label}</span></span>
            </span>
          ))}
        </div>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>
          <b style={{ color: "var(--ink)" }}>{statusText}</b>
          {!locked && data.moved > 0 && <> · <b style={{ color: "var(--pine)" }}>{data.moved} moved</b> {data.canEdit && <span style={{ cursor: "pointer", textDecoration: "underline", color: "var(--pine)" }} onClick={() => !busy && post("/api/roadmap", { action: "reset" })}>reset auto-sequence</span>}</>}
          {data.lastUnlockReason && <div style={{ marginTop: 4 }}>Unlocked — under revision. Reason: <i>{data.lastUnlockReason}</i> (the next lock creates a new version)</div>}
          {!locked && data.sentToCalendar === false && <div style={{ marginTop: 4, color: "var(--muted-2)" }}>Send to calendar is available only after the HR Head approves &amp; locks the roadmap.</div>}
        </div>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      {data.canBudget && (
        <div className="tabs">
          <button className={tab === "roadmap" ? "on" : ""} onClick={() => setTab("roadmap")}>Roadmap</button>
          <button className={tab === "budget" ? "on" : ""} onClick={() => setTab("budget")}>Budget &amp; allocation</button>
        </div>
      )}

      {tab === "budget" && data.budget ? <BudgetTab data={data} busy={busy} post={post} fmt={fmt} /> : (
        <>
          <ConstraintsPanel data={data} busy={busy} post={post} />

          <div className="rmgrid" style={{ marginBottom: 16 }}>
            {data.quarters.map((q) => {
              const load = q.items.reduce((s, p) => s + p.headcount, 0);
              const over = load > capacity;
              const committed = q.items.reduce((s, p) => s + (p.cost ?? 0), 0);
              return (
                <div className={`rmq2 ${q.blocked ? "blackout" : ""}`} key={q.key}>
                  <div className="qh"><span className="qn">{q.label}</span>{q.blocked ? <span className="lowconf">blocked</span> : <span style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 600 }}>{q.items.length} prog</span>}</div>
                  <div className="qbody">
                    {q.blocked && <div style={{ fontSize: 11.5, color: "var(--g-hi)", fontWeight: 600, padding: "2px 2px 8px" }}>Blocked — {q.reason}</div>}
                    {q.items.length ? q.items.map((p) => {
                      const [pt, pc] = prio(p.priority);
                      return (
                        <div className={`pcard ${cc(p.criticality)}`} key={p.id}>
                          <div className="pcnm">{p.name}</div>
                          <div className="pcmeta">{p.headcount} people · <span className={`sev ${pc}`}>{pt}</span>{applied && p.cost != null ? ` · ${fmt(p.cost)}` : ""}{p.moved ? " · moved" : ""}</div>
                          <span className={`pcbadge ${cc(p.criticality)}`}>{p.criticality}</span>
                          {!locked && data.canEdit && openKeys.length > 1 && (
                            <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 6 }}>
                              <span style={{ fontSize: 10, color: "var(--muted-2)", fontWeight: 600 }}>Move to</span>
                              <select value={q.key} disabled={busy} onChange={(e) => post("/api/roadmap", { action: "move", programmeId: p.id, quarter: e.target.value })} style={sel}>
                                {openKeys.map((k) => <option key={k} value={k}>{k}</option>)}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    }) : !q.blocked && <div style={{ fontSize: 11.5, color: "var(--muted-2)", textAlign: "center", padding: 12 }}>No programmes</div>}
                  </div>
                  <div style={{ padding: "10px 14px 12px", borderTop: "1px solid var(--line-2)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, fontWeight: 600 }}>
                      <span style={{ color: over ? "var(--g-hi)" : "var(--muted)" }}>Load {load} / {capacity}{over ? " · over capacity" : ""}</span>
                      {applied && data.canBudget && <span style={{ color: "var(--muted)" }} title={q.release != null ? `Budget release (${PHASING_LABEL[data.constraints.phasing]} phasing): ${fmt(q.release)}` : ""}>Committed {fmt(committed)}</span>}
                    </div>
                    <div className="loadbar"><i style={{ width: `${Math.min(100, (load / Math.max(1, capacity)) * 100)}%`, background: over ? "var(--g-hi)" : "var(--pine)" }} /></div>
                    {applied && data.canBudget && q.release != null && <div style={{ fontSize: 10.5, color: committed > q.release ? "var(--g-hi)" : "var(--muted-2)", marginTop: 5 }}>Release {fmt(q.release)} ({PHASING_LABEL[data.constraints.phasing].toLowerCase()}){committed > q.release ? " · committed above release" : ""}</div>}
                  </div>
                </div>
              );
            })}
          </div>

          {data.unplaced.length > 0 && (
            <div className="login-error" style={{ marginBottom: 12 }}>{data.unplaced.length} programme{data.unplaced.length === 1 ? "" : "s"} cannot be placed — every quarter is blocked: {data.unplaced.map((p) => p.name).join(", ")}.</div>
          )}

          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 18 }}>
            The four quarters divide the cycle window ({data.constraints.cycleStart} to {data.constraints.cycleEnd}) into equal periods. A quarter overlapping a blackout window or starting before the trainer-available date is blocked and receives no programmes. Programmes fill open quarters by priority, up to {data.constraints.maxPerQuarter} per quarter, with overflow to the last open quarter. Load is people in training against a per-quarter capacity of {capacity}.
            {applied && data.canBudget && " Committed cost per quarter comes from the Budget & allocation figures."}
            {data.netNew > 0 && <> Net-new / provisional needs ({data.netNew}) are <b>not scheduled</b> — they are routed to framework review, not the roadmap.</>}
          </div>
        </>
      )}

      {unlockOpen && (
        <ReasonModal title="Unlock the roadmap" body="Unlocking returns the roadmap to Draft. The reason is recorded in the Activity Log, and the next lock creates a new version." confirm="Unlock" busy={busy}
          onCancel={() => setUnlockOpen(false)}
          onConfirm={async (reason) => { if (await post("/api/roadmap", { action: "unlock", reason })) setUnlockOpen(false); }} />
      )}
    </>
  );
}

// ---------------------------------------------------------------- constraints panel
function ConstraintsPanel({ data, busy, post }: { data: RoadmapData; busy: boolean; post: (u: string, b: Record<string, unknown>) => Promise<boolean> }) {
  const editable = data.canEdit && data.state !== "locked";
  const [open, setOpen] = useState(data.state === "draft" && editable);
  const [c, setC] = useState<Constraints>(data.constraints);
  const set = <K extends keyof Constraints>(k: K, v: Constraints[K]) => setC((x) => ({ ...x, [k]: v }));
  const setB = (i: number, patch: Partial<Blackout>) => set("blackouts", c.blackouts.map((b, k) => (k === i ? { ...b, ...patch } : b)));
  const summary = `${data.constraints.cycleStart} → ${data.constraints.cycleEnd} · ${data.constraints.blackouts.length} blackout window${data.constraints.blackouts.length === 1 ? "" : "s"}${data.constraints.trainerFrom ? ` · trainers from ${data.constraints.trainerFrom}` : ""} · ${PHASING_LABEL[data.constraints.phasing]} phasing · capacity ${data.constraints.capacity} · max ${data.constraints.maxPerQuarter}/quarter`;

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead">
        <h3>Constraints {data.state !== "draft" && <span className="livebadge" style={{ marginLeft: 8 }}>✓ applied</span>}</h3>
        <button className="expandbtn" onClick={() => setOpen(!open)}>{open ? "Hide" : editable ? "Edit" : "View"}</button>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 0" }}>{summary}</p>
      {open && (
        <fieldset disabled={!editable || busy} style={{ border: 0, padding: 0, margin: "14px 0 0" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 12 }}>
            <label style={lbl}>Cycle start<input type="date" value={c.cycleStart} onChange={(e) => set("cycleStart", e.target.value)} style={inp} /></label>
            <label style={lbl}>Cycle end<input type="date" value={c.cycleEnd} onChange={(e) => set("cycleEnd", e.target.value)} style={inp} /></label>
            <label style={lbl}>Trainer available from <span style={{ color: "var(--muted-2)" }}>(optional)</span><input type="date" value={c.trainerFrom ?? ""} onChange={(e) => set("trainerFrom", e.target.value || null)} style={inp} /></label>
            <label style={lbl}>Budget phasing
              <select value={c.phasing} onChange={(e) => set("phasing", e.target.value as Constraints["phasing"])} style={inp}>
                <option value="even">Even</option><option value="front">Front-loaded</option><option value="back">Back-loaded</option>
              </select>
            </label>
            <label style={lbl}>Per-quarter capacity (people)<input type="number" min={1} value={c.capacity} onChange={(e) => set("capacity", Number(e.target.value))} style={inp} /></label>
            <label style={lbl}>Max programmes per quarter<input type="number" min={1} value={c.maxPerQuarter} onChange={(e) => set("maxPerQuarter", Number(e.target.value))} style={inp} /></label>
          </div>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)", margin: "16px 0 8px" }}>BLACKOUT WINDOWS</div>
          {c.blackouts.length === 0 && <div style={{ fontSize: 12, color: "var(--muted-2)", marginBottom: 8 }}>No blackout windows.</div>}
          {c.blackouts.map((b, i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, flexWrap: "wrap" }}>
              <input placeholder="Label (e.g. Year-end close)" value={b.label} onChange={(e) => setB(i, { label: e.target.value })} style={{ ...inp, flex: 1, minWidth: 160 }} />
              <input type="date" value={b.start} onChange={(e) => setB(i, { start: e.target.value })} style={inp} />
              <span style={{ color: "var(--muted)" }}>to</span>
              <input type="date" value={b.end} onChange={(e) => setB(i, { end: e.target.value })} style={inp} />
              <button type="button" className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => set("blackouts", c.blackouts.filter((_, k) => k !== i))}>Remove</button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
            <button type="button" className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => set("blackouts", [...c.blackouts, { label: "", start: "", end: "" }])}>+ Add blackout window</button>
            <button type="button" className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setC({ ...data.defaults, blackouts: c.blackouts })}>Restore defaults</button>
            <button type="button" className="btn" style={{ padding: "6px 12px", marginLeft: "auto" }} onClick={async () => { if (await post("/api/roadmap", { action: "constraints", ...c })) setOpen(false); }}>Apply constraints</button>
          </div>
        </fieldset>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- budget & allocation tab
function BudgetTab({ data, busy, post, fmt }: { data: RoadmapData; busy: boolean; post: (u: string, b: Record<string, unknown>) => Promise<boolean>; fmt: (n: number) => string }) {
  const b = data.budget!;
  const editable = data.canBudget && data.state !== "locked";
  const [rates, setRates] = useState<Rates>(b.rates);
  const [pot, setPot] = useState(b.pot);
  const [potMin, setPotMin] = useState(b.potMin);
  const [potMax, setPotMax] = useState(b.potMax);
  const [ov, setOv] = useState<Record<string, string>>({});
  const over = b.remaining < 0;
  const ratesDirty = (Object.keys(RATE_LABELS) as (keyof Rates)[]).some((k) => rates[k] !== b.rates[k]);
  const potDirty = pot !== b.pot || potMin !== b.potMin || potMax !== b.potMax;
  const step = Math.max(1, Math.round((potMax - potMin) / 100));

  return (
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      {!editable && <div className="anchornote">{data.state === "locked" ? "The roadmap is approved & locked — the budget is read-only until the HR Head unlocks it." : "Read-only."}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 16 }}>
        <div className="kpi"><div className="lab">Total pot</div><div className="val">{fmt(b.pot)}</div></div>
        <div className="kpi"><div className="lab">Allocated</div><div className="val">{fmt(b.allocated)}</div><div className="delta" style={{ color: "var(--muted)" }}>Programmes {fmt(b.programmeTotal)} + organisation-wide {fmt(b.allocated - b.programmeTotal)}</div></div>
        <div className="kpi"><div className="lab">Remaining</div>
          {over
            ? <><div className="val" style={{ color: "var(--g-hi)" }}>Over budget</div><div className="delta" style={{ color: "var(--g-hi)" }}>{fmt(-b.remaining)} over the pot</div></>
            : <div className="val" style={{ color: "var(--g-ok)" }}>{fmt(b.remaining)}</div>}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <div className="card">
          <div className="cardhead"><h3>Per-head rates <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>— thousands of the reporting currency</span></h3></div>
          <div style={{ display: "grid", gap: 8 }}>
            {(Object.keys(RATE_LABELS) as (keyof Rates)[]).map((k) => (
              <label key={k} style={{ display: "grid", gridTemplateColumns: "1fr 110px", alignItems: "center", gap: 10, fontSize: 12.5 }}>
                <span>{RATE_LABELS[k]}{k === "assessment" || k === "vendor" ? <span style={{ color: "var(--muted-2)" }}> · organisation-wide</span> : ""}</span>
                <input type="number" min={0} step={0.1} value={rates[k]} disabled={!editable} onChange={(e) => setRates((r) => ({ ...r, [k]: Number(e.target.value) }))} style={inp} />
              </label>
            ))}
          </div>
          {editable && <button className="btn" style={{ marginTop: 12 }} disabled={!ratesDirty} onClick={() => post("/api/roadmap/budget", { action: "rates", rates })}>Save rates</button>}
        </div>
        <div className="card">
          <div className="cardhead"><h3>Total budget pot</h3></div>
          <input type="range" min={potMin} max={potMax} step={step} value={Math.min(potMax, Math.max(potMin, pot))} disabled={!editable} onChange={(e) => setPot(Number(e.target.value))} style={{ width: "100%", accentColor: "var(--pine)" }} />
          <div className="budgetval" style={{ fontSize: 22 }}>{fmt(pot)}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginTop: 10 }}>
            <label style={lbl}>Pot<input type="number" min={0} value={pot} disabled={!editable} onChange={(e) => setPot(Number(e.target.value))} style={inp} /></label>
            <label style={lbl}>Lower bound<input type="number" min={0} value={potMin} disabled={!editable} onChange={(e) => setPotMin(Number(e.target.value))} style={inp} /></label>
            <label style={lbl}>Upper bound<input type="number" min={0} value={potMax} disabled={!editable} onChange={(e) => setPotMax(Number(e.target.value))} style={inp} /></label>
          </div>
          {editable && <button className="btn" style={{ marginTop: 12 }} disabled={!potDirty} onClick={() => post("/api/roadmap/budget", { action: "pot", pot, potMin, potMax })}>Save pot</button>}
        </div>
      </div>

      <div className="card pad0" style={{ marginBottom: 16, overflowX: "auto" }}>
        <div className="cardhead" style={{ padding: "14px 18px 0" }}><h3>Programme allocation</h3></div>
        <table>
          <thead><tr>{["Programme", "Quarter", "Category", "Headcount", "Rate", "Computed", "Manual override", "Fund", "Cost"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {b.lines.map((l) => (
              <tr key={l.id} style={{ opacity: l.funded ? 1 : 0.55 }}>
                <td style={td}><b>{l.name}</b><div style={{ fontSize: 11, color: "var(--muted-2)" }}>{l.departments.join(", ")}</div></td>
                <td style={td}>{l.quarter ?? "—"}</td>
                <td style={td}>{RATE_LABELS[l.category]}</td>
                <td style={td}>{l.headcount}</td>
                <td style={td}>{b.rates[l.category]}k</td>
                <td style={td}>{fmt(l.computed)}</td>
                <td style={td}>
                  {editable ? (
                    <span style={{ display: "flex", gap: 4 }}>
                      <input type="number" min={0} placeholder="—" value={ov[l.id] ?? (l.override != null ? String(l.override) : "")} onChange={(e) => setOv((o) => ({ ...o, [l.id]: e.target.value }))} style={{ ...inp, width: 110, padding: "5px 7px" }} />
                      {ov[l.id] !== undefined && <button className="expandbtn" onClick={async () => { if (await post("/api/roadmap/budget", { action: "override", programmeId: l.id, costOverride: ov[l.id] === "" ? null : Number(ov[l.id]) })) setOv((o) => { const n = { ...o }; delete n[l.id]; return n; }); }}>Save</button>}
                    </span>
                  ) : l.override != null ? fmt(l.override) : "—"}
                </td>
                <td style={td}><div className={`sw ${l.funded ? "on" : ""}`} title={l.funded ? "Fund on" : "Fund off"} onClick={() => editable && post("/api/roadmap/budget", { action: "fund", programmeId: l.id, funded: !l.funded })} style={{ cursor: editable ? "pointer" : "default" }} /></td>
                <td style={{ ...td, fontWeight: 700 }}>{fmt(l.cost)}</td>
              </tr>
            ))}
            {b.orgWide.map((o) => (
              <tr key={o.key} style={{ background: "#fafbfa" }}>
                <td style={td}><b>{o.label}</b><div style={{ fontSize: 11, color: "var(--muted-2)" }}>Organisation-wide line · all departments</div></td>
                <td style={td}>—</td><td style={td}>{o.label}</td><td style={td}>{b.population}</td><td style={td}>{o.rate}k</td><td style={td}>{fmt(o.cost)}</td><td style={td}>—</td><td style={td}>—</td>
                <td style={{ ...td, fontWeight: 700 }}>{fmt(o.cost)}</td>
              </tr>
            ))}
            <tr><td style={{ ...td, fontWeight: 700 }} colSpan={8}>Allocated</td><td style={{ ...td, fontWeight: 700 }}>{fmt(b.allocated)}</td></tr>
          </tbody>
        </table>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <RollUp title="By intervention" rows={b.byIntervention.map((r) => [r.category, r.cost])} total={b.allocated} fmt={fmt} />
        <RollUp title="By department" note="A programme's cost is split evenly across the departments it serves; organisation-wide lines are shared evenly across all departments." rows={b.byDepartment.map((r) => [r.department, r.cost])} total={b.allocated} fmt={fmt} />
      </div>
    </fieldset>
  );
}

function RollUp({ title, note, rows, total, fmt }: { title: string; note?: string; rows: [string, number][]; total: number; fmt: (n: number) => string }) {
  const sum = rows.reduce((a, [, v]) => a + v, 0);
  return (
    <div className="card">
      <div className="cardhead"><h3>{title}</h3></div>
      {note && <p style={{ fontSize: 11.5, color: "var(--muted)", margin: "-6px 0 10px" }}>{note}</p>}
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 10, alignItems: "center", fontSize: 12.5, padding: "5px 0", borderTop: "1px solid var(--line-2)" }}>
          <span>{k}<div className="loadbar" style={{ marginTop: 4 }}><i style={{ width: `${total ? (v / total) * 100 : 0}%`, background: "var(--pine)" }} /></div></span>
          <b style={{ textAlign: "right" }}>{fmt(v)}</b>
        </div>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 700, paddingTop: 8, borderTop: "1px solid var(--line)" }}><span>Total</span><span>{fmt(sum)}</span></div>
    </div>
  );
}

// ---------------------------------------------------------------- reason modal (unlock)
export function ReasonModal({ title, body, confirm, busy, onCancel, onConfirm }: { title: string; body: string; confirm: string; busy: boolean; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <>
      <div className="scrim" onClick={onCancel} />
      <div role="dialog" aria-modal="true" style={modal}>
        <h3 style={{ margin: "0 0 6px" }}>{title}</h3>
        <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "0 0 12px" }}>{body}</p>
        <label style={lbl}>Reason (required)<textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} style={{ ...inp, resize: "vertical" }} autoFocus /></label>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
          <button className="btn ghost" onClick={onCancel}>Keep locked</button>
          <button className="btn" disabled={busy || !reason.trim()} onClick={() => onConfirm(reason.trim())}>{confirm}</button>
        </div>
      </div>
    </>
  );
}

export const modal: React.CSSProperties = { position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: 440, maxWidth: "92vw", background: "#fff", borderRadius: 12, border: "1px solid var(--line)", boxShadow: "0 18px 40px rgba(20,32,28,.18)", padding: 20, zIndex: 51 };
const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 7, outline: 0, background: "#fff" };
const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: 12, color: "var(--muted)", fontWeight: 600 };
const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 11, padding: "3px 7px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };
const th: React.CSSProperties = { textAlign: "left", fontSize: 11, color: "var(--muted)", fontWeight: 700, padding: "10px 12px", borderBottom: "1px solid var(--line)" };
const td: React.CSSProperties = { fontSize: 12.5, padding: "9px 12px", borderBottom: "1px solid var(--line-2)", verticalAlign: "top" };
