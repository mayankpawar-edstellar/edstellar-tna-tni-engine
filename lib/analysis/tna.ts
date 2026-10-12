// Weighted TNA (BRD §6.9) + Non-Training Interventions (§6.9a). Ranks needs by importance of the
// skills gap only (formula §2.4). Contradicted (process/tooling) gaps are held out of training.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeEmployeeGaps, aggregateByItem, priorityScore, priorityBand, perceptionRows, domainGaps, type ItemGap } from "@/lib/analysis/gaps";

export interface RankedNeed extends ItemGap {
  score: number;
  band: "High" | "Medium" | "Low";
  bandCls: string;
  triangulation: string | null;
  interventionType: string;
}

export interface NonTrainingItem {
  themeId: string; name: string; rootCause: string; surveyRead: string | null; fgdFinding: string | null;
  recommendedAction: string; route: string; evidence: string | null;
}

function classifyIntervention(item: ItemGap): string {
  if (item.criticality === "C1") return "formal training"; // critical → structured, certifiable
  if (item.itemType === "competency") return "coaching";
  if (item.gap >= 1.5) return "formal training";
  if (item.gap >= 0.8) return "on-the-job";
  return "mentoring";
}

export async function computeRankedNeeds(organisationId: string): Promise<RankedNeed[]> {
  const gaps = await computeEmployeeGaps(organisationId);
  const items = aggregateByItem(gaps).filter((i) => i.gap > 0);

  // Confirmed contradicted items are routed out of training.
  const contradicted = new Set(
    (await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: "Contradicts", linkedItemKey: { not: null } } }))
      .map((t) => t.linkedItemKey as string)
  );
  const tags = new Map(
    (await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: { not: null }, linkedItemKey: { not: null } } }))
      .map((t) => [t.linkedItemKey as string, t.surveyRelation as string])
  );

  const scored = items
    .filter((i) => !contradicted.has(i.itemKey))
    .map((i) => ({ item: i, score: priorityScore(i.gap, i.criticality, i.headcount) }));
  const maxScore = Math.max(1, ...scored.map((s) => s.score));

  return scored
    .map(({ item: i, score }) => {
      const band = priorityBand(score, true, maxScore); // relative to this cycle's top score
      return { ...i, score: Math.round(score * 10) / 10, band: band.t, bandCls: band.cls, triangulation: tags.get(i.itemKey) ?? null, interventionType: classifyIntervention(i) };
    })
    .sort((a, b) => b.score - a.score);
}

const ROUTE: Record<string, { route: string; action: string }> = {
  Process: { route: "OD consulting / line management", action: "Process / role clarity — define expectations, cadence or ownership." },
  Tooling: { route: "IT / systems owner", action: "Tooling / systems fix — the capability exists but the tools don't support it." },
};

export async function computeNonTraining(organisationId: string): Promise<NonTrainingItem[]> {
  const themes = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: "Contradicts" } });
  return themes.map((t) => {
    const cause = /tool/i.test(t.rootCause) ? "Tooling" : /process/i.test(t.rootCause) ? "Process" : "Process";
    const r = ROUTE[cause] || { route: "OD consulting", action: "Organisational intervention." };
    const obs = t.evidenceJson ? (JSON.parse(t.evidenceJson) as string[]) : [];
    return { themeId: t.id, name: t.name, rootCause: cause, surveyRead: t.surveyFinding, fgdFinding: t.linkedItemName, recommendedAction: r.action, route: r.route, evidence: obs[0] ?? null };
  });
}

export interface TnaReportData {
  headline: { avgGap: number; materialGaps: number; c1Count: number; totalNeeds: number; assessed: number; heldCount: number; netNewCount: number };
  /** Self-vs-manager distribution (% of paired ratings). A data-quality / self-awareness signal,
   *  not a training need — it never enters the gap-importance ranking (BRD v2.0 §2.2). */
  perceptionDist: { over: number; under: number; aligned: number };
  workforce: { byDept: { k: string; n: number }[]; byLevel: { k: string; n: number }[]; total: number };
  ranked: RankedNeed[];
  perception: ReturnType<typeof perceptionRows> extends Promise<infer T> ? T : ReturnType<typeof perceptionRows>;
  domainGap: { domain: string; gap: number }[];
  triangulation: { direction: string; name: string; item: string; rootCause: string }[];
  nonTraining: NonTrainingItem[];
}

export async function computeTnaReport(organisationId: string): Promise<TnaReportData> {
  const gaps = await computeEmployeeGaps(organisationId);
  const ranked = await computeRankedNeeds(organisationId);
  const employees = await prisma.employee.findMany({ where: { organisationId, active: true }, select: { department: true, jobLevel: true } });
  const themes = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: { not: null } } });

  const byDept = tally(employees.map((e) => e.department));
  const byLevel = tally(employees.map((e) => e.jobLevel));
  const withGap = gaps.filter((g) => g.gap > 0);
  const avgGap = withGap.length ? round1(withGap.reduce((a, g) => a + g.gap, 0) / withGap.length) : 0;
  const paired = gaps.filter((g) => g.perception != null);
  const pct = (n: number) => (paired.length ? Math.round((n / paired.length) * 100) : 0);
  const over = paired.filter((g) => (g.perception ?? 0) > 0).length;
  const under = paired.filter((g) => (g.perception ?? 0) < 0).length;

  return {
    headline: {
      avgGap, materialGaps: ranked.filter((r) => r.gap >= 0.8).length, c1Count: ranked.filter((r) => r.criticality === "C1").length, totalNeeds: ranked.length,
      assessed: new Set(gaps.map((g) => g.employeeId)).size,
      heldCount: themes.filter((t) => t.surveyRelation === "Contradicts").length,
      netNewCount: themes.filter((t) => t.surveyRelation === "Extends").length,
    },
    perceptionDist: { over: pct(over), under: pct(under), aligned: pct(paired.length - over - under) },
    workforce: { byDept, byLevel, total: employees.length },
    ranked,
    perception: perceptionRows(gaps).slice(0, 8),
    domainGap: domainGaps(gaps),
    triangulation: themes.map((t) => ({ direction: t.surveyRelation!, name: t.name, item: t.linkedItemName, rootCause: t.rootCause })),
    nonTraining: await computeNonTraining(organisationId),
  };
}

function tally(vals: string[]): { k: string; n: number }[] {
  const m = new Map<string, number>();
  vals.forEach((v) => m.set(v || "—", (m.get(v || "—") || 0) + 1));
  return [...m.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n);
}
const round1 = (n: number) => Math.round(n * 10) / 10;
