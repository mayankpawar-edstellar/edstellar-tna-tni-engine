import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { computeEmployeeProfile } from "@/lib/analysis/gaps";

// Individual gap profile for a drill-down (BRD §6.8). Scope-guarded.
export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "gaps.view", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const employeeId = new URL(req.url).searchParams.get("employeeId") || "";

    // Managers/dept heads/employees are limited to their scope; admins/HR are org-wide.
    if (["MANAGER", "DEPT_HEAD", "EMPLOYEE"].includes(user.role)) {
      if (!(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: "Not in your scope." }, { status: 403 });
    }

    const profile = await computeEmployeeProfile(org.id, employeeId);
    if (!profile) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    return NextResponse.json({ profile });
  });
}
