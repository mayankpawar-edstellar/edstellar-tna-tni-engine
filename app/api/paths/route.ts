import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";

// Fetch a learning path's steps for an employee (scope-guarded).
export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "paths.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ steps: [] });
    const employeeId = new URL(req.url).searchParams.get("employeeId") || "";

    if (user.role === "EMPLOYEE" && user.employeeId !== employeeId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if ((user.role === "MANAGER" || user.role === "DEPT_HEAD") && !(await canAccessEmployee(user, employeeId))) return NextResponse.json({ error: "Not in your team." }, { status: 403 });

    const path = await prisma.learningPath.findUnique({
      where: { organisationId_employeeId: { organisationId: org.id, employeeId } },
      include: { steps: { orderBy: { order: "asc" } } },
    });
    return NextResponse.json({ steps: (path?.steps ?? []).map((s) => ({ id: s.id, order: s.order, title: s.title, itemName: s.itemName, currentLevel: s.currentLevel, targetLevel: s.targetLevel, intervention: s.intervention, quarter: s.quarter, prerequisite: s.prerequisite, status: s.status, isModified: s.isModified })) });
  });
}
