import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { getProgrammes, consolidateRequests, netNewNeeds } from "@/lib/analysis/tni";
import { computeNonTraining } from "@/lib/analysis/tna";
import { toXlsx, XLSX_MIME, type Cell } from "@/lib/export";
import { logActivity } from "@/lib/activity";

// Export TNI (§6.10): ranked programmes, employee requests, non-training interventions and the
// provisional net-new list, as one worksheet with section headers.
export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "tni.generate", "A");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const [programmes, requests, nonTraining, netNew] = await Promise.all([getProgrammes(org.id), consolidateRequests(org.id), computeNonTraining(org.id), netNewNeeds(org.id)]);

    const rows: Cell[][] = [["Programmes"], ["Rank", "Programme", "Domain", "Kind", "Criticality", "Gap severity", "Headcount", "Priority", "Calculation", "Intervention", "Target level", "Audience cohorts", "Self", "Manager", "Focus group", "Coverage %", "Funded"]];
    programmes.forEach((p) => rows.push([p.rank, p.name, p.domain ?? "", p.itemType, p.criticality, p.gapSeverity, p.headcount, p.priority, p.calculation, p.interventionType ?? "", `L${p.targetLevel}`, p.cohorts.map((c) => `${c.dept} (${c.n})`).join("; "), p.sourceCounts.self, p.sourceCounts.manager, p.sourceCounts.fgd, p.coverage ?? "", p.funded ? "Yes" : "No"]));
    rows.push([], ["Employee requests"], ["Request", "Requesters", "Departments", "Reason", "Match class", "Matched programme", "Candidate programme", "Disposition"]);
    requests.forEach((r) => rows.push([r.what, r.count, r.departments.join("; "), r.reason ?? "", r.match === "gap" ? "Matches a measured gap" : r.match === "netnew" ? "Net-new" : "Individual / niche", r.matchTo ?? "", r.candidate ? "Yes" : "", r.disposition ?? `(${r.offered})`]));
    rows.push([], ["Non-training interventions"], ["Item", "Root cause", "Survey read", "Focus-group finding", "Recommended action", "Route"]);
    nonTraining.forEach((n) => rows.push([n.name, n.rootCause, n.surveyRead ?? "", n.fgdFinding ?? "", n.recommendedAction, n.route]));
    rows.push([], ["Net-new needs (provisional — not ranked, routed to framework)"], ["Need", "Domain", "Facilitator severity", "Approximate audience"]);
    netNew.forEach((n) => rows.push([n.name, n.domain ?? "", n.severity, n.audience]));

    await logActivity({ actor: user, category: "TNI", action: `Exported the TNI (${programmes.length} programmes)`, entityType: "Organisation", entityId: org.id });
    return new NextResponse(Buffer.from(toXlsx(rows, "TNI")), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="TNI.xlsx"` } });
  });
}
