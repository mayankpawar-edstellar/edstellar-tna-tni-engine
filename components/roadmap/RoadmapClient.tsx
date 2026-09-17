"use client";
import { useState } from "react";

export interface RoadmapData {
  cycle: string;
  currency: { symbol: string; locale: string };
  quarters: { q: string; items: { id: string; name: string; headcount: number; criticality: string; priority: number; interventionType: string | null }[] }[];
  programmes: { id: string; name: string; headcount: number; interventionType: string | null }[];
}

// Default per-head rates by intervention (thousands of the reporting currency).
const DEFAULT_RATES: Record<string, number> = { "Formal training": 6, "formal training": 6, "Coaching": 9, coaching: 9, "On-the-job": 2, "on-the-job": 2, mentoring: 3, Mentoring: 3 };

export function RoadmapClient({ data }: { data: RoadmapData }) {
  const [budgetOn, setBudgetOn] = useState(false);
  const [pot, setPot] = useState(8_000_000);

  const fmt = (n: number) => data.currency.symbol + new Intl.NumberFormat(data.currency.locale, { maximumFractionDigits: 0 }).format(n);
  const costOf = (p: { headcount: number; interventionType: string | null }) => p.headcount * (DEFAULT_RATES[p.interventionType || "Formal training"] ?? 5) * 1000;
  const allocated = data.programmes.reduce((a, p) => a + costOf(p), 0);
  const remaining = pot - allocated;

  const critColor = (c: string) => (c === "C1" ? "var(--g-hi)" : c === "C2" ? "var(--brass)" : "var(--pine)");

  return (
    <>
      <div className="ph"><div><h1 className="serif">Roadmap</h1><p>The prioritised programmes sequenced across twelve months by gap-importance and dependency. {data.cycle}. Feeds the training calendar.</p></div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--muted)" }}><div className={`sw ${budgetOn ? "on" : ""}`} onClick={() => setBudgetOn(!budgetOn)} style={{ cursor: "pointer" }} />Budgeting (optional)</label>
      </div>

      {budgetOn && (
        <div className="budget" style={{ marginBottom: 18 }}>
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

      <div className="rmgrid">
        {data.quarters.map((q) => (
          <div className="rmq" key={q.q}>
            <h4>{q.q}</h4>
            {q.items.length === 0 ? <div style={{ fontSize: 11.5, color: "var(--muted-2)", textAlign: "center", padding: 12 }}>No programmes</div> :
              q.items.map((p) => (
                <div className="rmprog" key={p.id} style={{ borderLeftColor: critColor(p.criticality) }}>
                  <div className="rn">{p.name}</div>
                  <div className="rh">{p.headcount} people · {p.criticality}{budgetOn ? ` · ${fmt(costOf(p))}` : ""}</div>
                </div>
              ))}
          </div>
        ))}
      </div>
      <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 12 }}>Sequenced by gap-importance priority. Blackout windows and trainer availability re-flow the sequence in the calendar. All money figures in the reporting currency selected in setup.</p>
    </>
  );
}
