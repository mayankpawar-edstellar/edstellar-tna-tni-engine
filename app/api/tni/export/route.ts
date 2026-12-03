import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { getProgrammes, consolidateRequests, netNewNeeds } from "@/lib/analysis/tni";
import { computeNonTraining } from "@/lib/analysis/tna";
import { toXlsx, XLSX_MIME, type Cell } from "@/lib/export";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";

// Export TNI (§6.10): ranked programmes, employee requests, non-training interventions and the
// provisional net-new list, as one worksheet with section headers.
export async function GET() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    assertCan(user, "tni.generate", "A");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const [programmes, requests, nonTraining, netNew] = await Promise.all([getProgrammes(org.id), consolidateRequests(org.id), computeNonTraining(org.id), netNewNeeds(org.id)]);

    const rows: Cell[][] = [[t("Programmes")], [t("Rank"), t("Programme"), t("Domain"), t("Kind"), t("Criticality"), t("Gap severity"), t("Headcount"), t("Priority"), t("Calculation"), t("Intervention"), t("Target level"), t("Audience cohorts"), t("Self"), t("Manager"), t("Focus group"), t("Coverage %"), t("Funded")]];
    programmes.forEach((p) => rows.push([p.rank, p.name, p.domain ?? "", p.itemType, p.criticality, p.gapSeverity, p.headcount, p.priority, p.calculation, p.interventionType ?? "", `L${p.targetLevel}`, p.cohorts.map((c) => `${c.dept} (${c.n})`).join("; "), p.sourceCounts.self, p.sourceCounts.manager, p.sourceCounts.fgd, p.coverage ?? "", p.funded ? t("Yes") : t("No")]));
    rows.push([], [t("Employee requests")], [t("Request"), t("Requesters"), t("Departments"), t("Reason"), t("Match class"), t("Matched programme"), t("Candidate programme"), t("Disposition")]);
    requests.forEach((r) => rows.push([r.what, r.count, r.departments.join("; "), r.reason ?? "", r.match === "gap" ? t("Matches a measured gap") : r.match === "netnew" ? t("Net-new") : t("Individual / niche"), r.matchTo ?? "", r.candidate ? t("Yes") : "", r.disposition ?? `(${r.offered})`]));
    rows.push([], [t("Non-training interventions")], [t("Item"), t("Root cause"), t("Survey read"), t("Focus-group finding"), t("Recommended action"), t("Route")]);
    nonTraining.forEach((n) => rows.push([n.name, n.rootCause, n.surveyRead ?? "", n.fgdFinding ?? "", n.recommendedAction, n.route]));
    rows.push([], [t("Net-new needs (provisional — not ranked, routed to framework)")], [t("Need"), t("Domain"), t("Facilitator severity"), t("Approximate audience")]);
    netNew.forEach((n) => rows.push([n.name, n.domain ?? "", n.severity, n.audience]));

    await logActivity({ actor: user, category: "TNI", action: `Exported the TNI (${programmes.length} programmes)`, entityType: "Organisation", entityId: org.id });
    return new NextResponse(Buffer.from(toXlsx(rows, "TNI")), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="TNI.xlsx"` } });
  });
}
