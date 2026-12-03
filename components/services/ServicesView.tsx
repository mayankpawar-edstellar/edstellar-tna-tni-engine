import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { computeEmployeeGaps, priorityBand } from "@/lib/analysis/gaps";
import { computeRankedNeeds, computeNonTraining } from "@/lib/analysis/tna";
import { getProgrammes } from "@/lib/analysis/tni";
import { cycleHeadline } from "@/lib/analysis/dashboard";
import { CURRENCIES } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { ServicesClient, type ServicesData } from "@/components/services/ServicesClient";
import { CATALOGUE, OFFER, TIMELINES, budgetRanges } from "@/components/services/catalogue";
import { getT } from "@/lib/i18n/server";

const LEADERSHIP = /leader|leadership|supervis|manag|coach|people/i;

// Edstellar Services (BRD v2.1 §7.4) — a needs-to-offering bridge, not a marketplace. Recommendations
// follow the fixed rules below, each with the reason tied to this cycle's actual findings.
export async function ServicesView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();
  if (!org) return <><PageHeader title={t("Edstellar Services")} subtitle={t("Needs-to-offering bridge.")} /><div className="emptybox">{t("No cycle.")}</div></>;

  const gaps = await computeEmployeeGaps(org.id);
  const [programmes, nonTraining] = await Promise.all([getProgrammes(org.id), computeNonTraining(org.id)]);
  const head = cycleHeadline(gaps);

  // Priority programmes = High band (TNI programmes; ranked needs before TNI has run).
  let priority: { name: string; criticality: string; itemType: string; intervention: string | null; audience: string[] }[];
  if (programmes.length) {
    const max = Math.max(1, ...programmes.map((p) => p.priority));
    priority = programmes.filter((p) => priorityBand(p.priority, true, max).t === "High").map((p) => ({ name: p.name, criticality: p.criticality, itemType: p.itemType, intervention: p.interventionType, audience: p.audience }));
  } else {
    priority = (await computeRankedNeeds(org.id, gaps)).filter((n) => n.band === "High").map((n) => ({ name: n.name, criticality: n.criticality, itemType: n.itemType, intervention: n.interventionType, audience: n.departments }));
  }

  const recommended: ServicesData["recommended"] = [];
  const c1 = head.items.filter((i) => i.itemType === "skill" && i.criticality === "C1" && i.gap > 0);
  if (c1.length) recommended.push({ nm: OFFER.compliance, reason: c1.length === 1 ? t("1 critical (C1) skill gap — e.g. {examples}.", { examples: c1.slice(0, 2).map((i) => i.name).join(", ") }) : t("{n} critical (C1) skill gaps — e.g. {examples}.", { n: c1.length, examples: c1.slice(0, 2).map((i) => i.name).join(", ") }) });
  if (priority.length) recommended.push({ nm: OFFER.ct, reason: priority.length === 1 ? t("1 priority (High-band) programme — e.g. {examples} — suit an end-to-end managed programme.", { examples: priority.slice(0, 2).map((p) => p.name).join(", ") }) : t("{n} priority (High-band) programmes — e.g. {examples} — suit an end-to-end managed programme.", { n: priority.length, examples: priority.slice(0, 2).map((p) => p.name).join(", ") }) });
  const leaderProgs = [...programmes.map((p) => p.name), ...priority.map((p) => p.name)].filter((n) => LEADERSHIP.test(n));
  const leaderPeople = new Set(gaps.filter((g) => g.gap > 0 && (LEADERSHIP.test(g.role) || LEADERSHIP.test(g.level))).map((g) => g.employeeId)).size;
  if (leaderProgs.length || leaderPeople) recommended.push({ nm: OFFER.leadership, reason: leaderProgs.length ? (leaderProgs.length === 1 ? t("Leadership / supervisor programme in the plan — {examples}.", { examples: [...new Set(leaderProgs)].slice(0, 2).join(", ") }) : t("Leadership / supervisor programmes in the plan — {examples}.", { examples: [...new Set(leaderProgs)].slice(0, 2).join(", ") })) : t("{n} people in supervisor or leadership roles carry a gap.", { n: leaderPeople }) });
  if (nonTraining.length) recommended.push({ nm: OFFER.od, reason: nonTraining.length === 1 ? t("1 contradicted gap routed to non-training (process, tooling or organisational cause).") : t("{n} contradicted gaps routed to non-training (process, tooling or organisational cause).", { n: nonTraining.length }) });
  if (head.paired && head.perceptionPct > 0) recommended.push({ nm: OFFER.talent, reason: t("{pct}% of paired self and manager ratings diverge by 0.3 or more — objective assessment adds evidence.", { pct: head.perceptionPct }) });
  recommended.push({ nm: OFFER.sip, reason: t("Keep this cycle's skills data live between cycles — recommended for every organisation.") });

  // "Prefill from my needs": offerings matched to the priority programmes.
  const prefill = new Set<string>();
  for (const p of priority) {
    if (p.criticality === "C1") prefill.add(OFFER.compliance);
    if (p.itemType === "competency" || LEADERSHIP.test(p.name)) prefill.add(OFFER.leadership);
    const iv = (p.intervention || "").toLowerCase();
    if (iv.includes("formal")) prefill.add(OFFER.ilt);
    if (iv.includes("on-the-job") || iv.includes("mentor") || iv.includes("coach")) prefill.add(OFFER.blended);
  }
  if (priority.length) prefill.add(OFFER.ct);

  const cur = CURRENCIES[org.currency] ?? CURRENCIES.INR;
  const last = await prisma.serviceRequest.count({ where: { organisationId: org.id } });
  const data: ServicesData = {
    catalogue: CATALOGUE, recommended, prefill: [...prefill], priorityProgrammes: priority.map((p) => p.name),
    timelines: [...TIMELINES], budgets: budgetRanges(org.currency, cur.symbol, cur.locale), currencyLabel: cur.label,
    defaultContact: org.primaryContact ?? "", canRequest: can(user.role, "services.request", "F"), previousRequests: last,
  };
  return (
    <>
      <PageHeader title={t("Edstellar Services")} subtitle={t("A needs-to-offering bridge: connects the cycle's identified needs to Edstellar's offerings. It is a bridge, not a marketplace — it does not transact.")} />
      <ServicesClient data={data} />
    </>
  );
}
