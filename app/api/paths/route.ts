import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { getOrgSettings } from "@/lib/settings";
import { loadPath, redactForEmployee } from "@/components/paths/pathData";

// Fetch a learning path's steps for an employee (scope-guarded). The employee's own path hides the
// anchored current level / exact gap unless the manager rating is visible (§11.4).
export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "paths.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ steps: [] });
    const employeeId = new URL(req.url).searchParams.get("employeeId") || "";
    if (!(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: "Not in your scope." }, { status: 403 });
    const settings = await getOrgSettings(org.id);
    const payload = await loadPath(org.id, employeeId, { settings });
    const own = user.employeeId === employeeId;
    return NextResponse.json(own && !settings.managerRatingVisible ? redactForEmployee(payload) : payload);
  });
}
