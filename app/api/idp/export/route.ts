import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { getOrgSettings } from "@/lib/settings";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { buildIndividualPlans, redactPlan, planProgress } from "@/components/idp/planData";
import { toXlsx, XLSX_MIME, type Cell } from "@/lib/export";
import { logActivity } from "@/lib/activity";
import { levelWithName, gapBand } from "@/lib/rules";

// Export plan (§6.10) — one employee's plan as xlsx. The employee's own export follows §11.4.
export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "idp.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const employeeId = new URL(req.url).searchParams.get("employeeId") || "";
    if (!(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: "Not in your scope." }, { status: 403 });
    const settings = await getOrgSettings(org.id);
    const gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.employeeId === employeeId);
    let plan = (await buildIndividualPlans(org.id, gaps, settings))[0];
    if (!plan) return NextResponse.json({ error: "No plan for this employee." }, { status: 404 });
    const hide = user.employeeId === employeeId && !settings.managerRatingVisible;
    if (hide) plan = redactPlan(plan);
    const pr = planProgress(plan);

    const rows: Cell[][] = [
      ["Development plan", plan.name], ["Role", plan.role], ["Department", plan.dept], ["Level", plan.level], ["Reporting manager", plan.manager ?? "no manager"],
      ["Active priorities", pr.active], ["In progress", pr.inProgress], ["Completed", pr.done], ["Progress %", pr.pct], [],
      hide ? ["Focus area", "Kind", "Self rating", "Required", "Gap band", "Recommended action", "Target quarter", "Priority", "Status"]
        : ["Focus area", "Kind", "Current", "Required", "Gap", "Recommended action", "Target quarter", "Priority", "Status"],
    ];
    const line = (l: (typeof plan.active)[number], status: string): Cell[] => hide
      ? [l.name, l.itemType, l.self != null ? levelWithName(l.self) : "—", levelWithName(l.required), gapBand(l.gap).label, l.action, l.quarter, l.band, status]
      : [l.name, l.itemType, levelWithName(l.current), levelWithName(l.required), l.gap, l.action, l.quarter, l.band, status];
    plan.active.forEach((l) => rows.push(line(l, l.status)));
    if (plan.deferred.length) {
      rows.push([], ["Deferred watch list — carried to a later cycle or self-directed, never dropped"]);
      plan.deferred.forEach((l) => rows.push(line(l, "Deferred")));
    }
    await logActivity({ actor: user, category: "Development Plans", action: `Exported the development plan of ${plan.name}`, entityType: "Employee", entityId: employeeId });
    const fname = `IDP-${plan.name.replace(/[^\w]+/g, "_")}.xlsx`;
    return new NextResponse(Buffer.from(toXlsx(rows, "Plan")), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="${fname}"` } });
  });
}

