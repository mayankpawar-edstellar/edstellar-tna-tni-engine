import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { getOrgSettings } from "@/lib/settings";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { buildIndividualPlans, redactPlan, planProgress } from "@/components/idp/planData";
import { toXlsx, XLSX_MIME, type Cell } from "@/lib/export";
import { logActivity } from "@/lib/activity";
import { levelWithName, gapBand } from "@/lib/rules";
import { getT } from "@/lib/i18n/server";

// Export plan (§6.10) — one employee's plan as xlsx. The employee's own export follows §11.4.
export async function GET(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    assertCan(user, "idp.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const employeeId = new URL(req.url).searchParams.get("employeeId") || "";
    if (!(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: t("Not in your scope.") }, { status: 403 });
    const settings = await getOrgSettings(org.id);
    const gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.employeeId === employeeId);
    let plan = (await buildIndividualPlans(org.id, gaps, settings))[0];
    if (!plan) return NextResponse.json({ error: t("No plan for this employee.") }, { status: 404 });
    const hide = user.employeeId === employeeId && !settings.managerRatingVisible;
    if (hide) plan = redactPlan(plan);
    const pr = planProgress(plan);

    const rows: Cell[][] = [
      [t("Development plan"), plan.name], [t("Role"), plan.role], [t("Department"), plan.dept], [t("Level"), plan.level], [t("Reporting manager"), plan.manager ?? t("no manager")],
      [t("Active priorities"), pr.active], [t("In progress"), pr.inProgress], [t("Completed"), pr.done], [t("Progress %"), pr.pct], [],
      hide ? [t("Focus area"), t("Kind"), t("Self rating"), t("Required"), t("Gap band"), t("Recommended action"), t("Target quarter"), t("Priority"), t("Status")]
        : [t("Focus area"), t("Kind"), t("Current"), t("Required"), t("Gap"), t("Recommended action"), t("Target quarter"), t("Priority"), t("Status")],
    ];
    const line = (l: (typeof plan.active)[number], status: string): Cell[] => hide
      ? [l.name, t(l.itemType), l.self != null ? levelWithName(l.self) : "—", levelWithName(l.required), t(gapBand(l.gap).label), t(l.action), l.quarter, t(l.band), status]
      : [l.name, t(l.itemType), levelWithName(l.current), levelWithName(l.required), l.gap, t(l.action), l.quarter, t(l.band), status];
    plan.active.forEach((l) => rows.push(line(l, t(l.status))));
    if (plan.deferred.length) {
      rows.push([], [t("Deferred watch list — carried to a later cycle or self-directed, never dropped")]);
      plan.deferred.forEach((l) => rows.push(line(l, t("Deferred"))));
    }
    await logActivity({ actor: user, category: "Development Plans", action: `Exported the development plan of ${plan.name}`, entityType: "Employee", entityId: employeeId });
    const fname = `IDP-${plan.name.replace(/[^\w]+/g, "_")}.xlsx`;
    return new NextResponse(Buffer.from(toXlsx(rows, t("Plan"))), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="${fname}"` } });
  });
}

