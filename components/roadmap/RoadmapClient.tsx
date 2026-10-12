"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface Prog { id: string; name: string; headcount: number; criticality: string; priority: number; interventionType: string | null; moved: boolean }
export interface RoadmapData {
  cycle: string;
  currency: { symbol: string; locale: string };
  state: "draft" | "constrained" | "locked"; // follows the training calendar (constraints → lock)
  lockedLine: string | null;
  sentToCalendar: boolean;
  moved: number;
  netNew: number;
  capacity: number; // people in training per quarter
  canEdit: boolean;
  canSend: boolean;
  quarters: { key: string; label: string; blocked: boolean; items: Prog[] }[];
  maxPriority: number;
}

// Default per-head rates by intervention (thousands of the reporting currency).
const DEFAULT_RATES: Record<string, number> = { "Formal training": 6, "formal training": 6, "Coaching": 9, coaching: 9, "On-the-job": 2, "on-the-job": 2, mentoring: 3, Mentoring: 3 };

export function RoadmapClient({ data }: { data: RoadmapData }) {
  const router = useRouter();
  const [budgetOn, setBudgetOn] = useState(false);
  const [pot, setPot] = useState(8_000_000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const locked = data.state === "locked";
  const openKeys = data.quarters.filter((q) => !q.blocked).map((q) => q.key);
  const all = data.quarters.flatMap((q) => q.items);

  const fmt = (n: number) => data.currency.symbol + new Intl.NumberFormat(data.currency.locale, { maximumFractionDigits: 0 }).format(n);
  const costOf = (p: { headcount: number; interventionType: string | null }) => p.headcount * (DEFAULT_RATES[p.interventionType || "Formal training"] ?? 5) * 1000;
  const allocated = all.reduce((a, p) => a + costOf(p), 0);
  const remaining = pot - allocated;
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

  const status = locked ? `Approved & locked · ${data.lockedLine}`
    : data.state === "constrained" ? "Constraints applied — adjust quarters, review and approve"
    : "Auto-sequenced from TNI priority — move programmes between quarters to adjust";

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">Roadmap</h1><p>The {all.length} TNI programmes sequenced across the cycle by gap importance and dependency. Draft, constrained by real dates, then locked. {data.cycle}</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {data.sentToCalendar && <span className="livebadge">✓ Sent to calendar</span>}
          {locked || !data.canSend
            ? <Link className="btn" href="/calendar">Go to calendar ›</Link>
            : <button className="btn" disabled={busy} onClick={async () => { if (await post("/api/calendar", { action: "generate" })) router.push("/calendar"); }}>{data.sentToCalendar ? "Re-send to calendar" : "Send to calendar"}</button>}
        </div>
      </div>

      <div className="complete" style={{ marginBottom: 16 }}>
        <span style={{ fontWeight: 700 }}>{locked ? "Locked" : data.state === "constrained" ? "Constrained draft" : "Draft"}</span>
        <div className="compbar"><i style={{ width: `${locked ? 100 : data.state === "constrained" ? 66 : 33}%` }} /></div>
        <span>
          {status}
          {!locked && data.moved > 0 && <> · <b style={{ color: "var(--pine)" }}>{data.moved} moved</b> {data.canEdit && <span style={{ cursor: "pointer", textDecoration: "underline", color: "var(--pine)" }} onClick={() => !busy && post("/api/roadmap", { action: "reset" })}>reset auto-sequence</span>}</>}
        </span>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      <div className="rmgrid" style={{ marginBottom: 16 }}>
        {data.quarters.map((q) => {
          const load = q.items.reduce((s, p) => s + p.headcount, 0);
          const over = load > data.capacity;
          return (
            <div className={`rmq2 ${q.blocked ? "blackout" : ""}`} key={q.key}>
              <div className="qh"><span className="qn">{q.label}</span>{q.blocked ? <span className="lowconf">blackout</span> : <span style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 600 }}>{q.items.length} prog</span>}</div>
              <div className="qbody">
                {q.items.length ? q.items.map((p) => {
                  const [pt, pc] = prio(p.priority);
                  return (
                    <div className={`pcard ${cc(p.criticality)}`} key={p.id}>
                      <div className="pcnm">{p.name}</div>
                      <div className="pcmeta">{p.headcount} people · <span className={`sev ${pc}`}>{pt}</span>{budgetOn ? ` · ${fmt(costOf(p))}` : ""}{p.moved ? " · moved" : ""}</div>
                      <span className={`pcbadge ${cc(p.criticality)}`}>{p.criticality}</span>
                      {!locked && data.canEdit && openKeys.length > 1 && (
                        <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: 10, color: "var(--muted-2)", fontWeight: 600 }}>Move to</span>
                          <select value={q.key} disabled={busy} onChange={(e) => post("/api/roadmap", { action: "move", programmeId: p.id, quarter: e.target.value })} style={{ fontFamily: "inherit", fontSize: 11, padding: "3px 7px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" }}>
                            {openKeys.map((k) => <option key={k} value={k}>{k}</option>)}
                            {!openKeys.includes(q.key) && <option value={q.key}>{q.key}</option>}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                }) : <div style={{ fontSize: 11.5, color: "var(--muted-2)", textAlign: "center", padding: 12 }}>{q.blocked ? "Blocked by a blackout window" : "No programmes"}</div>}
              </div>
              <div style={{ padding: "10px 14px 12px", borderTop: "1px solid var(--line-2)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, fontWeight: 600 }}><span style={{ color: over ? "var(--g-hi)" : "var(--muted)" }}>Load {load}{over ? " · over capacity" : ""}</span><span style={{ color: "var(--muted)" }}>{budgetOn ? fmt(q.items.reduce((s, p) => s + costOf(p), 0)) : ""}</span></div>
                <div className="loadbar"><i style={{ width: `${Math.min(100, (load / data.capacity) * 100)}%`, background: over ? "var(--g-hi)" : "var(--pine)" }} /></div>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 18 }}>
        Quarters overlapping a blackout window (set in the calendar&apos;s constraints) are blocked, and their programmes re-flow into open quarters. Load is people in training against a per-quarter capacity of ~{data.capacity}.
        {data.netNew > 0 && <> Net-new / provisional needs ({data.netNew}) are <b>not scheduled</b> — they are routed to framework review, not the roadmap.</>}
      </div>

      {/* Optional currency-aware budgeting layer (BRD v2.0 §6.10) — on the same page, not a tab. */}
      <div className="card">
        <div className="cardhead">
          <h3>Budgeting <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12.5 }}>— optional</span></h3>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--muted)" }}><div className={`sw ${budgetOn ? "on" : ""}`} onClick={() => setBudgetOn(!budgetOn)} style={{ cursor: "pointer" }} />{budgetOn ? "On" : "Off"}</label>
        </div>
        {!budgetOn ? <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 0" }}>Turn on to set a total budget pot and see per-programme and per-quarter costs, in the reporting currency selected in setup.</p> : (
          <div className="budget">
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 4 }}>Total training budget</div>
              <input type="range" min={1_000_000} max={20_000_000} step={500_000} value={pot} onChange={(e) => setPot(Number(e.target.value))} />
              <div style={{ display: "flex", gap: 24, marginTop: 8 }}>
                <div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>Pot</div><div className="budgetval" style={{ fontSize: 20 }}>{fmt(pot)}</div></div>
                <div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>Allocated</div><div className="budgetval" style={{ fontSize: 20 }}>{fmt(allocated)}</div></div>
                <div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>Remaining</div><div className="budgetval" style={{ fontSize: 20, color: remaining < 0 ? "var(--g-hi)" : "var(--g-ok)" }}>{fmt(remaining)}</div></div>
              </div>
              {remaining < 0 && <div style={{ fontSize: 12, color: "var(--g-hi)", fontWeight: 600, marginTop: 6 }}>Over budget by {fmt(-remaining)} — raise the pot or defer programmes.</div>}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
