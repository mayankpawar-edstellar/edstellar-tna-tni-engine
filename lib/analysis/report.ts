// TNA Report model (BRD v2.1 §8.1) — report-specific aggregations behind every section, plus the
// deterministic default narrative (summary, findings, recommendations, one-liners, assumptions and
// risks, 30-60-90, conclusion) that saved / AI-drafted blocks override. Gap figures come from the
// shared cycle headline (lib/analysis/dashboard.ts) so the report, dashboard and analytics agree.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeEmployeeGaps, domainGaps, perceptionRows, priorityBand, levelLabels, getGapAnchor, itemCoverage, type EmployeeGap } from "@/lib/analysis/gaps";
import { computeRankedNeeds, computeNonTraining, type NonTrainingItem } from "@/lib/analysis/tna";
import { getProgrammes } from "@/lib/analysis/tni";
import { computeRoadmap, loadBudgetConfig, computeBudgetFigures } from "@/lib/analysis/roadmap";
import { cycleHeadline, type CycleHeadline } from "@/lib/analysis/dashboard";
import { cycleFlow, parseSettings, anchorFormula, ANCHOR_LABEL, critOf, PERCEPTION_HINT, perceptionClass, type GapAnchor } from "@/lib/rules";
import { CURRENCIES } from "@/lib/constants";
import { parseExcluded } from "@/components/tna/sections";
import type { TnaNarrative } from "@/lib/ai/tna-narrative";
import { tx } from "@/lib/i18n/config";

type KN = { k: string; n: number };
const tally = (vals: (string | null | undefined)[], blank = "Unassigned"): KN[] => {
  const m = new Map<string, number>();
  vals.forEach((v) => { const k = (v ?? "").trim() || blank; m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));
};
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const r1 = (n: number) => Math.round(n * 10) / 10;
const ppl = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Standard implication per triangulation verdict (§8.1). */
export const VERDICT_IMPLICATION: Record<string, string> = {
  Contradicts: tx("Held out of training, routed as a non-training intervention"),
  Extends: tx("Net-new, pending framework amendment"),
  Corroborates: tx("Confirms the training need"),
};

export interface ReportModel {
  anchor: GapAnchor;
  cover: {
    client: string; region: string | null; preparedBy: string; logoPath: string | null;
    cycleName: string | null; cycleStart: string | null; cycleEnd: string | null;
    frameworkVersion: string | null; employeesInScope: number;
    status: "Draft" | "Approved"; version: string; approvedByName: string | null; approvedAt: string | null; unlockReason: string | null;
    sponsor: string | null; owner: string | null; contact: string | null; currency: string;
    dataCutoff: string; validUntil: string | null;
    approvers: string[]; reviewers: string[];
    history: { at: string; who: string; action: string; reason: string | null }[];
  };
  headline: Omit<CycleHeadline, "items"> & { priorityProgrammes: number };
  context: { vision: string | null; goals: string | null; priorities: string | null; standards: string[] };
  method: { departments: number; roles: number; levels: number; scope: { dept: string; roles: string[]; n: number }[]; selfResponses: number; managerResponses: number; focusGroups: number; themes: number; responseRate: number; formula: string; excluded: number };
  workforce: { total: number; byBU: KN[]; byDept: KN[]; byTeam: KN[]; byRole: KN[]; byLevel: KN[]; byLocation: KN[] };
  roles: { title: string; department: string | null; level: string; headcount: number; skills: number; c1: number; criticality: string }[];
  skillsFw: { total: number; byDomain: { domain: string; n: number; c1: number }[]; byCrit: KN[]; reqDist: KN[] };
  compFw: { total: number; byCategory: KN[]; critical: number; standard: number; list: { name: string; category: string | null; criticality: string; required: number }[] };
  skillGap: { departments: string[]; domains: string[]; cells: Record<string, number>; domainGap: { domain: string; gap: number }[]; top: { name: string; domain: string | null; criticality: string; gap: number; headcount: number }[]; contradictedHeld: number };
  compGap: { name: string; criticality: string; avgRequired: number; avgCurrent: number; gap: number; headcount: number }[];
  perception: { rows: { name: string; avgSelf: number; avgManager: number; delta: number; direction: string; implication: string }[]; split: { aligned: number; over: number; under: number } };
  triangulation: { counts: Record<string, number>; rows: { theme: string; finding: string; verdict: string; rootCause: string; implication: string }[] };
  netNew: { name: string; domain: string | null; finding: string | null; audience: string }[];
  nonTraining: NonTrainingItem[];
  needs: { rows: { rank: number; name: string; domain: string | null; headcount: number; criticality: string; band: string; bandCls: string; critDefaulted?: boolean }[]; source: "tni" | "ranked"; requests: { total: number; items: number; folded: number; proposed: number; review: number; idp: number } };
  investment: { currency: string; budget: number; perEmployee: number; headcount: number; funded: number; programmes: number; focus: string; c1Share: number } | null;
  roadmap: { key: string; label: string; blocked: boolean; reason: string | null; progs: string[] }[];
  narrative: Required<TnaNarrative>;
  hasSavedNarrative: boolean;
  excluded: string[];
}

/** Compute everything the report renders. Pass `gaps` to reuse an already-computed set. */
export async function computeReportModel(organisationId: string, opts: { gaps?: EmployeeGap[] } = {}): Promise<ReportModel> {
  const gaps = opts.gaps ?? (await computeEmployeeGaps(organisationId));
  const [org, anchor, report, employees, roles, skills, comps, roleSkills, fwLocked, survey, themes, fgCount, approvers, reviewers, history, labelOf, programmes, reqItems, nonTraining] = await Promise.all([
    prisma.organisation.findUniqueOrThrow({ where: { id: organisationId } }),
    getGapAnchor(organisationId),
    prisma.tnaReport.findUnique({ where: { organisationId } }),
    prisma.employee.findMany({ where: { organisationId, active: true }, select: { businessUnit: true, department: true, team: true, jobRole: true, jobLevel: true, location: true, excludedFromAssessment: true } }),
    prisma.role.findMany({ where: { organisationId }, include: { roleSkills: { include: { skill: { include: { domain: true } } } } } }),
    prisma.skill.findMany({ where: { organisationId, retired: false }, include: { domain: true } }),
    prisma.competency.findMany({ where: { organisationId, retired: false } }),
    prisma.roleSkill.findMany({ where: { role: { organisationId }, skill: { retired: false } }, select: { requiredLevel: true } }),
    prisma.frameworkVersion.findFirst({ where: { organisationId, status: "locked" }, orderBy: { lockedAt: "desc" } }),
    prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } }),
    prisma.theme.findMany({ where: { organisationId, status: "confirmed" }, orderBy: { createdAt: "asc" } }),
    prisma.focusGroup.count({ where: { organisationId } }),
    prisma.user.findMany({ where: { role: { in: ["HR_HEAD", "SUPER_ADMIN", "ADMIN"] }, active: true, isPlatformStaff: false }, select: { name: true } }),
    prisma.user.findMany({ where: { role: "PROGRAM_ADMIN", active: true }, select: { name: true } }),
    prisma.activityLog.findMany({ where: { entityType: "TnaReport", entityId: organisationId, OR: [{ action: { contains: "lock" } }, { action: { contains: "Lock" } }] }, orderBy: { createdAt: "asc" } }),
    levelLabels(organisationId),
    getProgrammes(organisationId),
    prisma.tniRequestItem.findMany({ where: { organisationId } }),
    computeNonTraining(organisationId),
  ]);
  const head = cycleHeadline(gaps);
  const { items, ...headRest } = head;
  const excluded = parseExcluded(report?.excludedSectionsJson);
  const currency = org.currency || "INR";

  // ---- responses (self / manager) for methodology
  const responses = survey ? await prisma.surveyResponse.groupBy({ by: ["raterType"], where: { surveyId: survey.id, status: "submitted" }, _count: true }) : [];
  const respOf = (t: string) => responses.find((r) => r.raterType === t)?._count ?? 0;

  // ---- prioritised needs: TNI programmes (fallback: ranked needs before TNI runs)
  let needsRows: ReportModel["needs"]["rows"]; let source: "tni" | "ranked" = "tni";
  if (programmes.length) {
    const max = Math.max(1, ...programmes.map((p) => p.priority));
    needsRows = programmes.map((p, i) => { const b = priorityBand(p.priority, true, max); return { rank: i + 1, name: p.name, domain: p.domain, headcount: p.headcount, criticality: p.criticality, band: b.t, bandCls: b.cls, critDefaulted: p.criticalityDefaulted }; });
  } else {
    source = "ranked";
    needsRows = (await computeRankedNeeds(organisationId, gaps)).map((n, i) => ({ rank: i + 1, name: n.name, domain: n.domain, headcount: n.headcount, criticality: n.criticality, band: n.band, bandCls: n.bandCls, critDefaulted: n.criticalityDefaulted }));
  }
  let requests = { total: reqItems.reduce((a, r) => a + r.requesters, 0), items: reqItems.length, folded: 0, proposed: 0, review: 0, idp: 0 };
  reqItems.forEach((r) => {
    const d = r.disposition || "";
    if (d.startsWith("Fold")) requests.folded++; else if (d.startsWith("Propose")) requests.proposed++; else if (d.startsWith("Route")) requests.review++; else if (d.startsWith("Send")) requests.idp++;
  });
  if (!reqItems.length && survey) {
    const dr = await prisma.devRequest.findMany({ where: { surveyId: survey.id }, select: { what: true } });
    requests = { ...requests, total: dr.length, items: new Set(dr.map((r) => r.what.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean)).size };
  }

  // ---- skill gap heatmap: department × domain (mean of the anchored employee gap records)
  const skillRecs = gaps.filter((g) => g.itemType === "skill" && g.domain);
  const hm = new Map<string, number[]>();
  skillRecs.forEach((g) => { const k = `${g.department}|${g.domain}`; const a = hm.get(k) || []; a.push(g.gap); hm.set(k, a); });
  const cells: Record<string, number> = {};
  hm.forEach((v, k) => { cells[k] = r1(avg(v)); });
  const dg = domainGaps(gaps);

  // ---- perception: widest divergences (|Δ| ≥ 0.3, up to 8)
  const pRows = perceptionRows(gaps).filter((p) => perceptionClass(p.delta) !== "Aligned").slice(0, 8).map((p) => {
    const c = perceptionClass(p.delta)!;
    return { name: p.name, avgSelf: p.avgSelf, avgManager: p.avgManager, delta: p.delta, direction: c === "Over-confident" ? tx("Self above manager (over-confident)") : tx("Self below manager (under-confident)"), implication: PERCEPTION_HINT[c] };
  });

  // ---- triangulation
  const judged = themes.filter((t) => t.surveyRelation);
  const counts: Record<string, number> = { Corroborates: 0, Contradicts: 0, Extends: 0 };
  judged.forEach((t) => { counts[t.surveyRelation!] = (counts[t.surveyRelation!] || 0) + 1; });
  const parseArr = (j: string | null) => { try { const v = j ? JSON.parse(j) : []; return Array.isArray(v) ? (v as string[]) : []; } catch { return []; } };

  // ---- roles & criticality
  const empByRole = new Map(tally(employees.map((e) => e.jobRole)).map((x) => [x.k, x.n]));
  const critRank: Record<string, number> = { C1: 1, C2: 2, C3: 3, C4: 4 };
  const roleRows = roles.map((r) => {
    const live = r.roleSkills.filter((rs) => !rs.skill.retired);
    const crits = live.map((rs) => critOf(rs.skill.criticality, rs.skill.domain?.criticality).crit);
    const top = crits.sort((a, b) => critRank[a] - critRank[b])[0] ?? "—";
    return { title: r.title, department: r.department, level: labelOf(r.jobLevel), headcount: empByRole.get(r.title) ?? 0, skills: live.length, c1: crits.filter((c) => c === "C1").length, criticality: top };
  }).sort((a, b) => b.headcount - a.headcount);

  // ---- learning investment (indicative: per-employee rate × headcount over funded programmes)
  let investment: ReportModel["investment"] = null;
  try {
    if (programmes.length) {
      const cfg = await loadBudgetConfig(organisationId);
      const fig = computeBudgetFigures({
        rates: cfg.rates, pot: cfg.pot, potMin: cfg.potMin, potMax: cfg.potMax, population: employees.length, departments: [],
        programmes: programmes.map((p) => ({ id: p.id, name: p.name, interventionType: p.interventionType, headcount: p.headcount, audience: p.audience, funded: p.funded, costOverride: p.costOverride, quarter: null, criticality: p.criticality, priority: p.priority })),
      });
      const funded = fig.lines.filter((l) => l.funded);
      const hc = funded.reduce((a, l) => a + l.headcount, 0);
      const c1 = funded.filter((l) => l.criticality === "C1").reduce((a, l) => a + l.cost, 0);
      const highs = needsRows.filter((n) => n.band === "High").slice(0, 3).map((n) => n.name);
      investment = {
        currency, budget: fig.programmeTotal, headcount: hc, perEmployee: hc ? Math.round(fig.programmeTotal / hc) : 0,
        funded: funded.length, programmes: fig.lines.length, c1Share: fig.programmeTotal ? Math.round((c1 / fig.programmeTotal) * 100) : 0,
        focus: highs.length ? highs.join(", ") : tx("No High-band programme"),
      };
    }
  } catch { investment = null; }

  // ---- roadmap preview
  let roadmap: ReportModel["roadmap"] = [];
  try {
    const rm = await computeRoadmap(organisationId);
    roadmap = rm.quarters.map((q) => ({ key: q.key, label: q.label, blocked: q.blocked, reason: q.reason ?? null, progs: q.progs.map((p) => p.name) }));
  } catch { roadmap = []; }

  // ---- coverage below 60 % (risk register)
  let lowCoverage = 0;
  try { lowCoverage = [...(await itemCoverage(organisationId, gaps)).values()].filter((c) => c.inScope > 0 && c.lowConfidence).length; } catch { lowCoverage = 0; }
  const critDefaulted = skills.filter((s) => !s.criticality && !s.domain?.criticality).length;
  const defMissing = comps.filter((c) => c.definitionMissing).length;
  const reqDefaulted = new Set(gaps.filter((g) => g.requiredDefaulted).map((g) => g.itemKey)).size;

  const standards = parseArr(org.standardsJson);
  const assessedPct = employees.length ? Math.round((head.assessed / employees.length) * 100) : 0;
  const netNew = judged.filter((t) => t.surveyRelation === "Extends").map((t) => {
    const parts = [t.affectedDepartmentsJson, t.affectedRolesJson, t.affectedLevelsJson].flatMap((j) => parseArr(j));
    return { name: t.name, domain: t.domain, finding: t.focusGroupFinding ?? t.surveyFinding, audience: parts.length ? parts.join(", ") : t.affected || "—" };
  });
  const highCount = needsRows.filter((n) => n.band === "High").length;

  // ---- deterministic default narrative
  const fmtMoney = (n: number) => { const c = CURRENCIES[currency] ?? CURRENCIES.INR; return c.symbol + Math.round(n).toLocaleString(c.locale); };
  const topNeed = needsRows[0];
  const topDomain = dg[0];
  const contradicted = counts.Contradicts;
  // Focus groups can be left out of the cycle (Organisation Setup → Cycle design); with no themes the
  // report says so rather than implying the groups ran and found nothing.
  const fgdInCycle = cycleFlow(parseSettings(org.settingsJson)).focusGroups;
  const fgdSentence = !fgdInCycle && !themes.length
    ? "Focus groups were not part of this cycle, so needs rest on self and manager ratings"
    : `Focus-group triangulation ${contradicted ? `held ${contradicted} contradicted gap${contradicted === 1 ? "" : "s"} out of training` : "did not contradict any measured gap"}`;
  const findings: string[] = [];
  if (topNeed) findings.push(`${topNeed.name} is the top-priority need — ${ppl(topNeed.headcount)}, ${topNeed.criticality}, ${topNeed.band} priority band.`);
  if (head.c1Gaps) findings.push(`${head.c1Gaps} critical (C1) item${head.c1Gaps === 1 ? "" : "s"} carry a measured gap and must be closed first.`);
  if (topDomain) findings.push(`${topDomain.domain} shows the widest domain gap (${topDomain.gap.toFixed(1)} levels on the 0–3 axis).`);
  if (head.paired) findings.push(`${head.perceptionPct}% of paired self and manager ratings diverge by 0.3 or more (${head.split.over}% over-confident, ${head.split.under}% under-confident) — a data-quality signal, not a training need.`);
  if (contradicted) findings.push(`${contradicted} survey gap${contradicted === 1 ? " was" : "s were"} contradicted by the focus groups and held out of training as non-training interventions.`);
  else if (netNew.length) findings.push(`${netNew.length} net-new need${netNew.length === 1 ? "" : "s"} surfaced in the focus groups, pending a framework amendment.`);
  const recs: string[] = [];
  if (topNeed) recs.push(`Launch ${topNeed.name} first, sized to the ${ppl(topNeed.headcount)} carrying the gap.`);
  if (head.c1Gaps) recs.push("Prioritise C1 programmes in the first open quarter of the roadmap.");
  if (nonTraining.length) recs.push(`Route the ${nonTraining.length} non-training item${nonTraining.length === 1 ? "" : "s"} to their owners (process, tooling or OD) rather than to training.`);
  if (head.split.over >= 20) recs.push("Plan against manager-anchored gaps and brief employees on the self-rating divergence before IDP conversations.");
  recs.push("Approve the roadmap and budget, then hand the locked calendar to delivery.");

  const defaults: Required<TnaNarrative> = {
    executiveOverview: head.assessed
      ? `This cycle assessed ${head.assessed.toLocaleString()} of ${employees.length.toLocaleString()} employees in scope against ${skills.length} skills and ${comps.length} competencies. The average item proficiency gap is ${head.avgGap.toFixed(2)} levels, with ${head.itemsWithGap} items carrying a gap and ${head.c1Gaps} of them critical (C1). ${needsRows.length} prioritised need${needsRows.length === 1 ? "" : "s"} feed TNI, ${highCount} in the High priority band.\n\nNeeds are ranked purely by the importance of the skills gap (gap × criticality × headcount). ${fgdSentence}; the perception gap is reported as a data-quality signal and does not enter the ranking.`
      : "No ratings have been submitted yet. The overview is drafted automatically once the survey has self and manager ratings.",
    topFindings: findings.slice(0, 5),
    topRecommendations: recs.slice(0, 5),
    context: org.vision || org.goals || org.priorities
      ? `The findings are framed against ${org.name}'s strategic context captured at setup. The context explains why the gaps matter; it does not re-order the gap-importance ranking.`
      : "No strategic context was captured at setup.",
    conclusion: `The ${needsRows.length} prioritised need${needsRows.length === 1 ? "" : "s"} in this report become programme demand items in TNI, are sequenced on the 12-month roadmap and dated on the training calendar. Non-training items are routed to their owners and stay out of the training plan.`,
    assumptions: [
      `Framework completeness: findings assume the locked framework is complete for every role.${critDefaulted || reqDefaulted || defMissing ? ` ${critDefaulted} skill${critDefaulted === 1 ? "" : "s"} use a defaulted criticality (C2), ${reqDefaulted} competenc${reqDefaulted === 1 ? "y uses" : "ies use"} a defaulted required level and ${defMissing} definition${defMissing === 1 ? " is" : "s are"} missing — these are flagged.` : ""}`,
      `Self-rating inflation: ${head.split.over}% of paired ratings put self above manager. Gaps use ${anchorFormula(anchor)}, so self-rating inflation does not inflate the ranking.`,
      `Tooling-vs-skill holds: ${contradicted} gap${contradicted === 1 ? " is" : "s are"} held as process or tooling causes. If a root cause is misjudged, a real skill need could be delayed by a cycle.`,
      `Coverage below 60%: ${lowCoverage} item${lowCoverage === 1 ? " has" : "s have"} response coverage below 60% — treated as low confidence and not used to drive spend.`,
    ],
    plan30_60_90: {
      d30: "Approve and lock this report; confirm the TNI programmes, owners and the roadmap constraints; brief department heads on their findings.",
      d60: "Approve the roadmap and budget; lock the training calendar and notify nominees; route non-training items to their owners.",
      d90: "Deliver the first-quarter programmes (C1 first); start IDP conversations; review attendance and early feedback.",
    },
    oneLiners: {
      cover: `Training needs analysis for ${org.name}${org.region ? ` (${org.region})` : ""}, ${org.cycleName ?? "current cycle"} — ${employees.length.toLocaleString()} employees in scope.`,
      exec: head.assessed ? `${head.assessed} employees assessed; average gap ${head.avgGap.toFixed(2)}; ${needsRows.length} prioritised needs, ${head.c1Gaps} C1.` : "Awaiting submitted ratings.",
      context: standards.length ? `Framed by the setup vision, goals and ${standards.length} applicable standard${standards.length === 1 ? "" : "s"}.` : "Framed by the setup strategic context.",
      method: `${head.assessed} of ${employees.length} employees assessed (${assessedPct}%); ${anchorFormula(anchor)}.`,
      workforce: `${employees.length} employees across ${tally(employees.map((e) => e.department)).length} departments and ${roles.length} roles.`,
      roles: `${roleRows.filter((r) => r.c1 > 0).length} of ${roleRows.length} roles carry at least one C1 skill.`,
      skillsfw: `${skills.length} skills in ${new Set(skills.map((s) => s.domainId).filter(Boolean)).size} domains, ${skills.filter((s) => critOf(s.criticality, s.domain?.criticality).crit === "C1").length} critical (C1).`,
      compfw: `${comps.length} competencies, ${comps.filter((c) => c.criticality === "C1").length} critical (C1).`,
      skillgap: topDomain ? `Widest gap in ${topDomain.domain} (${topDomain.gap.toFixed(1)}); ${head.c1Gaps} C1 items carry a gap.` : "No skill gaps measured yet.",
      compgap: (() => { const c = items.filter((i) => i.itemType === "competency" && i.gap > 0); return c.length ? `${c.length} competencies carry a gap; widest is ${c[0].name} (${c[0].gap.toFixed(1)}).` : "No competency gaps measured."; })(),
      perception: `${head.split.aligned}% aligned · ${head.split.over}% over-confident · ${head.split.under}% under-confident (|Δ| ≥ 0.3).`,
      triangulation: `${counts.Corroborates} corroborated · ${counts.Contradicts} contradicted · ${counts.Extends} extended.`,
      netnew: netNew.length ? `${netNew.length} net-new need${netNew.length === 1 ? "" : "s"} surfaced, pending framework amendment.` : "No net-new needs surfaced.",
      nontraining: nonTraining.length ? `${nonTraining.length} item${nonTraining.length === 1 ? "" : "s"} routed to non-training owners.` : "No non-training interventions.",
      needs: `${needsRows.length} prioritised needs, ${highCount} High band; ${requests.total} employee requests → ${requests.items} demand items.`,
      investment: investment ? `Indicative budget ${fmtMoney(investment.budget)} for ${investment.funded} funded programmes (${fmtMoney(investment.perEmployee)} per employee).` : "No funded programmes yet.",
      roadmap: roadmap.length ? `${roadmap.filter((q) => !q.blocked).length} open quarters; ${roadmap.filter((q) => q.blocked).length} blocked.` : "Roadmap not drafted yet.",
      risks: "Four standing risks: framework completeness, self-rating inflation, tooling-vs-skill holds and low coverage.",
      next: "Approve the roadmap and budget, then hand the locked calendar to delivery.",
    },
  };

  // Saved blocks override defaults (non-empty only); one-liners merge per section.
  let saved: Partial<TnaNarrative> = {};
  try { saved = report?.narrativeJson ? JSON.parse(report.narrativeJson) : {}; } catch { saved = {}; }
  const pick = <T,>(v: T | undefined, d: T, empty: (x: T) => boolean) => (v !== undefined && v !== null && !empty(v) ? v : d);
  const narrative: Required<TnaNarrative> = {
    executiveOverview: pick(saved.executiveOverview, defaults.executiveOverview, (x) => !x.trim()),
    topFindings: pick(saved.topFindings, defaults.topFindings, (x) => !x.length).slice(0, 5),
    topRecommendations: pick(saved.topRecommendations, defaults.topRecommendations, (x) => !x.length).slice(0, 5),
    context: pick(saved.context, defaults.context, (x) => !x.trim()),
    conclusion: pick(saved.conclusion, defaults.conclusion, (x) => !x.trim()),
    assumptions: pick(saved.assumptions, defaults.assumptions, (x) => !x.length),
    plan30_60_90: { ...defaults.plan30_60_90, ...(saved.plan30_60_90 ?? {}) },
    oneLiners: { ...defaults.oneLiners, ...Object.fromEntries(Object.entries(saved.oneLiners ?? {}).filter(([, v]) => typeof v === "string" && v.trim())) },
  };

  return {
    anchor,
    cover: {
      client: org.name, region: org.region, logoPath: org.logoPath,
      preparedBy: `Edstellar TNA/TNI Engine${org.programmeOwner ? ` · ${org.programmeOwner} (Programme owner)` : ""}`,
      cycleName: org.cycleName, cycleStart: iso(org.cycleStart), cycleEnd: iso(org.cycleEnd),
      frameworkVersion: fwLocked?.version ?? null, employeesInScope: employees.length,
      status: report?.status === "locked" ? tx("Approved") : tx("Draft"), version: report?.version ?? "v1",
      approvedByName: report?.approvedByName ?? null, approvedAt: iso(report?.approvedAt), unlockReason: report?.unlockReason ?? null,
      sponsor: org.sponsor, owner: org.programmeOwner, contact: org.primaryContact, currency: CURRENCIES[currency]?.label ?? currency,
      dataCutoff: iso(survey?.closesAt) ?? new Date().toISOString().slice(0, 10), validUntil: iso(org.cycleEnd),
      approvers: approvers.map((u) => u.name), reviewers: reviewers.map((u) => u.name),
      history: history.map((h) => ({ at: h.createdAt.toISOString().slice(0, 10), who: h.actorName, action: h.action, reason: h.reason })),
    },
    headline: { ...headRest, priorityProgrammes: highCount },
    context: { vision: org.vision, goals: org.goals, priorities: org.priorities, standards },
    method: {
      departments: tally(employees.map((e) => e.department)).length, roles: roles.length, levels: tally(employees.map((e) => e.jobLevel)).length,
      scope: tally(employees.map((e) => e.department)).map(({ k, n }) => ({ dept: k, n, roles: [...new Set(roles.filter((r) => r.department === k).map((r) => r.title))] })),
      selfResponses: respOf("self"), managerResponses: respOf("manager"), focusGroups: fgCount, themes: themes.length,
      responseRate: assessedPct, formula: `${anchorFormula(anchor)} (${ANCHOR_LABEL[anchor]} as the current-level anchor; calibrated values take precedence; self where there is no manager rating)`,
      excluded: employees.filter((e) => e.excludedFromAssessment).length,
    },
    workforce: {
      total: employees.length, byBU: tally(employees.map((e) => e.businessUnit)), byDept: tally(employees.map((e) => e.department)),
      byTeam: tally(employees.map((e) => e.team)), byRole: tally(employees.map((e) => e.jobRole)),
      byLevel: tally(employees.map((e) => (e.jobLevel ? labelOf(e.jobLevel) : null))), byLocation: tally(employees.map((e) => e.location)),
    },
    roles: roleRows,
    skillsFw: {
      total: skills.length,
      byDomain: [...new Set(skills.map((s) => s.domain?.name ?? "Unassigned"))].map((d) => {
        const inD = skills.filter((s) => (s.domain?.name ?? "Unassigned") === d);
        return { domain: d, n: inD.length, c1: inD.filter((s) => critOf(s.criticality, s.domain?.criticality).crit === "C1").length };
      }).sort((a, b) => b.n - a.n),
      byCrit: tally(skills.map((s) => critOf(s.criticality, s.domain?.criticality).crit)).sort((a, b) => a.k.localeCompare(b.k)),
      reqDist: tally(roleSkills.map((r) => `L${r.requiredLevel}`)).sort((a, b) => a.k.localeCompare(b.k)),
    },
    compFw: {
      total: comps.length, byCategory: tally(comps.map((c) => c.category)),
      critical: comps.filter((c) => c.criticality === "C1").length, standard: comps.filter((c) => c.criticality !== "C1").length,
      list: comps.map((c) => ({ name: c.name, category: c.category, criticality: c.criticality, required: c.requiredLevel })).sort((a, b) => a.criticality.localeCompare(b.criticality) || a.name.localeCompare(b.name)),
    },
    skillGap: {
      departments: [...new Set(skillRecs.map((g) => g.department))].sort(), domains: dg.map((d) => d.domain), cells, domainGap: dg,
      top: items.filter((i) => i.itemType === "skill" && i.gap > 0).slice(0, 10).map((i) => ({ name: i.name, domain: i.domain, criticality: i.criticality, gap: i.gap, headcount: i.headcount })),
      contradictedHeld: contradicted,
    },
    compGap: items.filter((i) => i.itemType === "competency").map((i) => ({ name: i.name, criticality: i.criticality, avgRequired: i.avgRequired, avgCurrent: i.avgCurrent, gap: i.gap, headcount: i.headcount })),
    perception: { rows: pRows, split: head.split },
    triangulation: {
      counts,
      rows: judged.map((t) => ({ theme: t.name, finding: t.surveyFinding || t.linkedItemName, verdict: t.surveyRelation!, rootCause: t.rootCause, implication: VERDICT_IMPLICATION[t.surveyRelation!] ?? "" })),
    },
    netNew, nonTraining,
    needs: { rows: needsRows, source, requests },
    investment, roadmap,
    narrative, hasSavedNarrative: !!report?.narrativeJson,
    excluded,
  };
}
