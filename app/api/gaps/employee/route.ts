import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { computeEmployeeProfile } from "@/lib/analysis/gaps";
import type { GapAnchor } from "@/lib/rules";
import { getT } from "@/lib/i18n/server";

const ANCHORS: GapAnchor[] = ["manager", "average", "lower"];

// Individual gap profile for a drill-down (BRD §6.8). Scope-guarded. `?anchor=` previews another
// anchor (saved view); otherwise the organisation's active anchor applies.
export async function GET(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "gaps.view", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const sp = new URL(req.url).searchParams;
    const employeeId = sp.get("employeeId") || "";
    const a = sp.get("anchor");
    const anchor = a && (ANCHORS as string[]).includes(a) ? (a as GapAnchor) : undefined;

    // Managers/dept heads/employees are limited to their scope; admins/HR are org-wide.
    if (["MANAGER", "DEPT_HEAD", "EMPLOYEE"].includes(user.role)) {
      if (!(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: t("Not in your scope.") }, { status: 403 });
    }

    const profile = await computeEmployeeProfile(org.id, employeeId, { anchor });
    if (!profile) return NextResponse.json({ error: t("Employee not found") }, { status: 404 });
    return NextResponse.json({ profile });
  });
}
