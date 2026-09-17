import { getActiveOrg } from "@/lib/org";
import { computeEmployeeGaps, domainGaps, aggregateByItem } from "@/lib/analysis/gaps";
import { PageHeader } from "@/components/PageHeader";

// Seeded illustrative prior baseline (BRD §7.5) — labelled illustrative until a real prior cycle exists.
const PRIOR = { label: "Prior cycle (illustrative)", avgGap: 1.68, c1Gaps: 6, perception: 33 };

function heat(g: number) { return g >= 2 ? "var(--g-crit)" : g >= 1.3 ? "var(--g-hi)" : g >= 0.7 ? "var(--g-mod)" : "var(--g-ok)"; }

export async function AnalyticsView() {
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Analytics" subtitle="Cycle-over-cycle trends." /><div className="emptybox">No cycle.</div></>;

  const gaps = await computeEmployeeGaps(org.id);
  const withGap = gaps.filter((g) => g.gap > 0);
  const items = aggregateByItem(gaps);
  const now = {
    avgGap: withGap.length ? Math.round((withGap.reduce((a, g) => a + g.gap, 0) / withGap.length) * 100) / 100 : 0,
    c1Gaps: items.filter((i) => i.criticality === "C1" && i.gap > 0).length,
    perception: (() => { const p = gaps.filter((g) => g.perception != null); return p.length ? Math.round((p.filter((g) => (g.perception ?? 0) > 0).length / p.length) * 100) : 0; })(),
  };
  const doms = domainGaps(gaps);

  const trend = (label: string, prev: number, cur: number, unit = "") => {
    const better = cur < prev;
    return (
      <div className="card">
        <div className="cardhead"><h3>{label}</h3></div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <div className="serif" style={{ fontSize: 30, fontWeight: 600 }}>{cur}{unit}</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: better ? "var(--g-ok)" : "var(--g-hi)" }}>{better ? "▼" : "▲"} from {prev}{unit}</div>
        </div>
        <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 4 }}>vs {PRIOR.label}</div>
      </div>
    );
  };

  return (
    <>
      <PageHeader title="Analytics" subtitle="An illustrative cycle-over-cycle comparison. This is a single-cycle engine, so the prior baseline is seeded and clearly labelled — not multi-cycle predictive intelligence." />
      <div className="anchornote" style={{ background: "var(--brass-050)", borderColor: "#e8d6ad" }}><div><b>Illustrative.</b> This cycle&apos;s figures are live; the prior period is a seeded baseline. Comparison becomes meaningful once a second real cycle completes.</div></div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 18 }}>
        {trend("Average gap", PRIOR.avgGap, now.avgGap)}
        {trend("Critical (C1) needs", PRIOR.c1Gaps, now.c1Gaps)}
        {trend("Over-confident (perception)", PRIOR.perception, now.perception, "%")}
      </div>

      <div className="card">
        <div className="cardhead"><h3>Gap by domain — this cycle</h3><span className="chip">live</span></div>
        {doms.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>No domain gaps yet — complete the survey.</p> : (
          <div className="hbars">
            {doms.map((d) => <div className="hbar-row" key={d.domain}><span className="hbar-lab">{d.domain}</span><div className="hbar-track"><i style={{ width: `${(d.gap / 3) * 100}%`, background: heat(d.gap) }} /></div><span className="hbar-val">{d.gap.toFixed(1)}</span></div>)}
          </div>
        )}
      </div>
      <p style={{ color: "var(--muted-2)", fontSize: 11, marginTop: 10 }}>Programme impact and cycle trends become available once training is delivered and a second cycle runs — out of scope for this single-cycle engagement (BRD §4.2).</p>
    </>
  );
}
