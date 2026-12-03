// TNI (BRD §6.10, v2.1): cluster deduplicated needs into programme demand items, consolidate
// self-nominated employee requests into demand, and list net-new (Extends) needs provisionally.
// Same-person multi-source merging (self + manager → one person-need, via the org anchor) runs
// before many-people clustering (one programme per canonical item, audience cohorts preserved).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeRankedNeeds } from "@/lib/analysis/tna";
import { computeEmployeeGaps, type EmployeeGap } from "@/lib/analysis/gaps";
import { getRoleInstrument } from "@/lib/survey/instrument";
import { getOrgSettings } from "@/lib/settings";
import { CRIT_WEIGHT, type Criticality } from "@/lib/constants";
import { coverageBand, DEFAULT_SETTINGS } from "@/lib/rules";
import { tx } from "@/lib/i18n/config";

/** @deprecated v2.1 — the threshold is OrgSettings.reqThreshold (default 20). Kept for old imports. */
export const REQ_THRESHOLD = DEFAULT_SETTINGS.reqThreshold;

export interface SourceCounts {
  self: number; manager: number; fgd: number; collapsed: number; people: number;
  severity: number; coverage: number; criticalityDefaulted?: boolean; requiredDefaulted?: boolean;
}
export interface TraceEntry { employee: string; source: "Self" | "Manager" | "FGD"; gap: number | null; department?: string }
export interface Cohort { dept: string; n: number }

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Response coverage per item (% of the people whose role requires the item who have a rating for it).
 * Computed locally — lib/analysis/gaps.ts does not export an item-coverage helper. < 60 % is low
 * confidence (coverageBand) and is excluded from spend (programme funded = false).
 */
export async function itemCoverage(organisationId: string, gaps: EmployeeGap[]): Promise<Map<string, number>> {
  const emps = await prisma.employee.findMany({ where: { organisationId, active: true, excludedFromAssessment: false, jobRole: { not: null } }, select: { jobRole: true } });
  const perRole = new Map<string, { title: string; n: number }>();
  emps.forEach((e) => { const k = e.jobRole!.toLowerCase(); const r = perRole.get(k) || { title: e.jobRole!, n: 0 }; r.n++; perRole.set(k, r); });
  const eligible = new Map<string, number>();
  for (const { title, n } of perRole.values()) {
    const inst = await getRoleInstrument(organisationId, title);
    inst.skills.forEach((s) => eligible.set(`skill:${s.skillId}`, (eligible.get(`skill:${s.skillId}`) || 0) + n));
    inst.competencies.forEach((c) => eligible.set(`competency:${c.competencyId}`, (eligible.get(`competency:${c.competencyId}`) || 0) + n));
  }
  const rated = new Map<string, Set<string>>();
  gaps.forEach((g) => { const k = `${g.itemType}:${g.itemKey}`; const s = rated.get(k) || new Set<string>(); s.add(g.employeeId); rated.set(k, s); });
  const out = new Map<string, number>();
  for (const [k, n] of eligible) out.set(k, n ? Math.min(100, Math.round(((rated.get(k)?.size ?? 0) / n) * 100)) : 0);
  return out;
}

/** Generate/refresh TNI programme demand items from the ranked needs. */
export async function generateProgrammes(organisationId: string): Promise<number> {
  const gaps = await computeEmployeeGaps(organisationId);
  const ranked = await computeRankedNeeds(organisationId, gaps);
  const coverage = await itemCoverage(organisationId, gaps);
  // Focus-group signal: confirmed themes linked to the item that did not contradict the survey.
  const themes = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", linkedItemKey: { not: null }, NOT: { surveyRelation: "Contradicts" } } });
  // Keep roadmap / budget decisions across a regeneration (matched by canonical item).
  const previous = new Map((await prisma.tniProgramme.findMany({ where: { organisationId } })).map((p) => [`${p.itemType}:${p.itemKey}`, p]));

  await prisma.tniProgramme.deleteMany({ where: { organisationId } });
  let n = 0;
  for (const need of ranked) {
    // Step 1 — same-person merge: each employee's self + manager ratings are already one person-need
    // (current = anchor). Step 2 — many-people clustering: every person-need on this item → one programme.
    const recs = gaps.filter((g) => g.itemType === need.itemType && g.itemKey === need.itemKey && g.gap > 0);
    const fgdThemes = themes.filter((t) => t.linkedItemKey === need.itemKey);
    const cohorts = tallyCohorts(recs.map((r) => r.department));
    const trace: TraceEntry[] = [];
    for (const r of recs) {
      if (r.self != null) trace.push({ employee: r.employeeName, source: "Self", gap: round1(Math.max(0, r.required - r.self)), department: r.department });
      if (r.managerOriginal != null) trace.push({ employee: r.employeeName, source: "Manager", gap: round1(Math.max(0, r.required - (r.manager ?? r.managerOriginal))), department: r.department });
    }
    fgdThemes.forEach((t) => trace.push({ employee: t.name, source: "FGD", gap: null }));
    const cov = coverage.get(`${need.itemType}:${need.itemKey}`) ?? 0;
    const counts: SourceCounts = {
      self: recs.filter((r) => r.self != null).length,
      manager: recs.filter((r) => r.managerOriginal != null).length,
      fgd: fgdThemes.length,
      collapsed: 0, people: recs.length, severity: need.gap, coverage: cov,
      criticalityDefaulted: need.criticalityDefaulted, requiredDefaulted: need.requiredDefaulted,
    };
    counts.collapsed = counts.self + counts.manager + counts.fgd;
    const prev = previous.get(`${need.itemType}:${need.itemKey}`);
    const lowConfidence = coverageBand(cov).lowConfidence;
    await prisma.tniProgramme.create({
      data: {
        organisationId, name: need.name, itemType: need.itemType, itemKey: need.itemKey,
        domain: need.domain, targetLevel: Math.max(1, Math.min(4, Math.round(need.avgRequired))), criticality: need.criticality,
        headcount: need.headcount, priority: need.score, interventionType: need.interventionType,
        audienceJson: JSON.stringify(cohorts), sourceCountsJson: JSON.stringify(counts), traceJson: JSON.stringify(trace),
        // Low-confidence (< 60 % coverage) items never drive spend.
        funded: lowConfidence ? false : prev?.funded ?? true,
        quarterOverride: prev?.quarterOverride ?? null, costOverride: prev?.costOverride ?? null,
      },
    });
    n++;
  }
  return n;
}

function tallyCohorts(depts: string[]): Cohort[] {
  const m = new Map<string, number>();
  depts.forEach((d) => m.set(d || "—", (m.get(d || "—") || 0) + 1));
  return [...m.entries()].map(([dept, n]) => ({ dept, n })).sort((a, b) => b.n - a.n);
}

/** audienceJson was string[] before v2.1 and is [{dept,n}] now — read either. */
function parseCohorts(json: string | null): Cohort[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown[];
    return v.map((x) => (typeof x === "string" ? { dept: x, n: 0 } : { dept: String((x as Cohort).dept), n: Number((x as Cohort).n) || 0 }));
  } catch { return []; }
}
function parseJson<T>(json: string | null, fallback: T): T {
  if (!json) return fallback;
  try { return JSON.parse(json) as T; } catch { return fallback; }
}

export async function getProgrammes(organisationId: string) {
  const rows = await prisma.tniProgramme.findMany({ where: { organisationId }, orderBy: { priority: "desc" } });
  return rows.map((p, i) => {
    const weight = CRIT_WEIGHT[p.criticality as Criticality] ?? 2;
    const counts = parseJson<Partial<SourceCounts>>(p.sourceCountsJson, {});
    // Gap severity is stored with the counts; older rows recover it from priority = gap × weight × headcount (§2.4).
    const gapSeverity = counts.severity ?? (p.headcount > 0 ? round1(p.priority / (weight * p.headcount)) : 0);
    const cohorts = parseCohorts(p.audienceJson);
    const coverage = counts.coverage ?? null;
    return {
      id: p.id, rank: i + 1, name: p.name, domain: p.domain, itemType: p.itemType, itemKey: p.itemKey, targetLevel: p.targetLevel,
      criticality: p.criticality, headcount: p.headcount, priority: p.priority, interventionType: p.interventionType,
      quarterOverride: p.quarterOverride, funded: p.funded, costOverride: p.costOverride,
      /** Department names (kept for roadmap / calendar callers). */
      audience: cohorts.map((c) => c.dept),
      /** v2.1: audience cohorts with headcounts. */
      cohorts,
      gapSeverity, critWeight: weight,
      calculation: `${gapSeverity.toFixed(1)} × ${weight} × ${p.headcount} = ${round1(p.priority)}`,
      sourceCounts: { self: counts.self ?? 0, manager: counts.manager ?? 0, fgd: counts.fgd ?? 0, collapsed: counts.collapsed ?? 0, people: counts.people ?? p.headcount },
      trace: parseJson<TraceEntry[]>(p.traceJson, []),
      coverage, lowConfidence: coverage != null && coverageBand(coverage).lowConfidence,
      criticalityDefaulted: !!counts.criticalityDefaulted, requiredDefaulted: !!counts.requiredDefaulted,
    };
  });
}
export type TniProgrammeRow = Awaited<ReturnType<typeof getProgrammes>>[number];

/** §6.10 TNI summary: consolidated − merged = deduplicated person-needs behind the programmes. */
export function tniSummary(programmes: TniProgrammeRow[], netNewCount: number) {
  const consolidated = programmes.reduce((a, p) => a + p.sourceCounts.collapsed, 0);
  const deduplicated = programmes.reduce((a, p) => a + p.sourceCounts.people, 0);
  return { consolidated, merged: Math.max(0, consolidated - deduplicated), deduplicated, programmes: programmes.length, netNew: netNewCount };
}

// --------------------------------------------------------------------------- employee requests
export type MatchClass = "gap" | "netnew" | "individual";
export type Disposition = "Fold into existing programme" | "Propose as programme" | "Route to review" | "Send to IDPs";

export interface ConsolidatedRequest {
  key: string; what: string; count: number; departments: string[]; reasons: string[]; reason: string | null;
  match: MatchClass; matchTo: string | null; matchedProgrammeId: string | null; candidate: boolean;
  /** The one disposition the rules offer for this item (v2.1 §6.10). */
  offered: Disposition;
  /** The disposition recorded on the item (TniRequestItem), shown as its status. */
  disposition: string | null; decidedByName: string | null; decidedAt: string | null;
  requesterIds: string[];
}

/** Disposition rules: matched → fold; net-new ≥ threshold → propose; net-new < threshold → review; individual → IDPs. */
export function offeredDisposition(match: MatchClass, count: number, threshold: number): Disposition {
  if (match === "gap") return tx("Fold into existing programme");
  if (match === "individual") return tx("Send to IDPs");
  return count >= threshold ? tx("Propose as programme") : tx("Route to review");
}

const normKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Consolidate employee development requests into demand items (many-people-same-need). A demand
 * signal only — requests never change gap severity, gap scores or the TNA ranking.
 * Match class: Matches a measured gap (keyword match to a ranked need, linked to its programme);
 * Individual / niche (a single requester, no measured gap); otherwise Net-new — at any volume.
 */
export async function consolidateRequests(organisationId: string, threshold?: number): Promise<ConsolidatedRequest[]> {
  const survey = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  if (!survey) return [];
  const thr = threshold ?? (await getOrgSettings(organisationId)).reqThreshold;
  const requests = await prisma.devRequest.findMany({ where: { surveyId: survey.id } });
  if (requests.length === 0) return [];
  const employees = await prisma.employee.findMany({ where: { organisationId }, select: { id: true, department: true } });
  const deptOf = new Map(employees.map((e) => [e.id, e.department]));
  const ranked = await computeRankedNeeds(organisationId);
  const programmes = await prisma.tniProgramme.findMany({ where: { organisationId }, select: { id: true, itemType: true, itemKey: true } });
  const progOf = new Map(programmes.map((p) => [`${p.itemType}:${p.itemKey}`, p.id]));
  const saved = new Map((await prisma.tniRequestItem.findMany({ where: { organisationId } })).map((r) => [r.key, r]));

  const map = new Map<string, { what: string; people: Set<string>; depts: Set<string>; reasons: string[] }>();
  for (const r of requests) {
    const key = normKey(r.what);
    if (!key) continue;
    const e = map.get(key) || { what: r.what.trim(), people: new Set<string>(), depts: new Set<string>(), reasons: [] };
    e.people.add(r.employeeId);
    const d = deptOf.get(r.employeeId); if (d) e.depts.add(d);
    if (r.why?.trim()) e.reasons.push(r.why.trim());
    map.set(key, e);
  }

  return [...map.entries()].map(([key, e]) => {
    const lower = e.what.toLowerCase();
    const words = lower.split(/\W+/).filter((w) => w.length > 4);
    const matchNeed = ranked.find((n) => lower.includes(n.name.toLowerCase()) || words.some((w) => n.name.toLowerCase().includes(w)));
    const count = e.people.size;
    const match: MatchClass = matchNeed ? "gap" : count <= 1 ? "individual" : "netnew";
    const s = saved.get(key);
    return {
      key, what: e.what, count, departments: [...e.depts].sort(), reasons: e.reasons.slice(0, 2), reason: e.reasons[0] ?? null,
      match, matchTo: matchNeed?.name ?? null,
      matchedProgrammeId: matchNeed ? progOf.get(`${matchNeed.itemType}:${matchNeed.itemKey}`) ?? null : null,
      candidate: match === "netnew" && count >= thr,
      offered: offeredDisposition(match, count, thr),
      disposition: s?.disposition ?? null, decidedByName: s?.decidedByName ?? null, decidedAt: s?.decidedAt?.toISOString() ?? null,
      requesterIds: [...e.people],
    };
  }).sort((a, b) => b.count - a.count || a.what.localeCompare(b.what));
}

/** Requests summary: total individual requests, consolidated items, candidate programmes, requests matched to a gap. */
export function requestSummary(items: ConsolidatedRequest[]) {
  return {
    total: items.reduce((a, r) => a + r.count, 0),
    consolidated: items.length,
    candidates: items.filter((r) => r.candidate).length,
    matched: items.filter((r) => r.match === "gap").reduce((a, r) => a + r.count, 0),
  };
}

// --------------------------------------------------------------------------- net-new (Extends)
export interface NetNewNeed { themeId: string; name: string; domain: string | null; severity: string; audience: string }

/** Extends needs: provisional — not ranked, not sent to the roadmap, routed to the framework amendment. */
export async function netNewNeeds(organisationId: string): Promise<NetNewNeed[]> {
  const themes = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: "Extends" }, orderBy: { createdAt: "asc" } });
  return themes.map((t) => {
    const parts = [t.affectedDepartmentsJson, t.affectedRolesJson, t.affectedLevelsJson].flatMap((j) => parseJson<string[]>(j, []));
    return { themeId: t.id, name: t.name, domain: t.domain, severity: t.severity, audience: parts.length ? parts.join(", ") : t.affected || "—" };
  });
}
