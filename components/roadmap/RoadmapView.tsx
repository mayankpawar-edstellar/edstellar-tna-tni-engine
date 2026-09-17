import { getActiveOrg } from "@/lib/org";
import { getProgrammes } from "@/lib/analysis/tni";
import { CURRENCIES } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { RoadmapClient, type RoadmapData } from "@/components/roadmap/RoadmapClient";

export async function RoadmapView() {
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Roadmap" subtitle="12-month sequenced plan." /><div className="emptybox">No cycle.</div></>;

  const programmes = await getProgrammes(org.id);
  if (programmes.length === 0) {
    return <><PageHeader title="Roadmap" subtitle="Twelve-month sequenced plan of programme demand items, with an optional budgeting layer." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No programmes to sequence</div><div>Generate programmes in TNI first.</div></div></>;
  }

  // Sequence by priority into four quarters (highest first).
  const sorted = [...programmes].sort((a, b) => b.priority - a.priority);
  const perQ = Math.ceil(sorted.length / 4);
  const quarters = ["Q1", "Q2", "Q3", "Q4"].map((q, i) => ({
    q,
    items: sorted.slice(i * perQ, (i + 1) * perQ).map((p) => ({ id: p.id, name: p.name, headcount: p.headcount, criticality: p.criticality, priority: p.priority, interventionType: p.interventionType })),
  }));

  const cur = CURRENCIES[org.currency] || CURRENCIES.INR;
  const data: RoadmapData = {
    cycle: org.cycleName ?? "",
    currency: { symbol: cur.symbol, locale: cur.locale },
    quarters,
    programmes: programmes.map((p) => ({ id: p.id, name: p.name, headcount: p.headcount, interventionType: p.interventionType })),
  };
  return <RoadmapClient data={data} />;
}
