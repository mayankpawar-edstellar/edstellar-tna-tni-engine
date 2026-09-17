import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";

// Completion dashboard by department (BRD §6.4). Self + manager completion, sorted lowest first.
export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "surveyAnalysis.view", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ byDept: [], totals: null });
    const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
    if (!survey) return NextResponse.json({ byDept: [], totals: null });

    const employees = await prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { id: true, department: true, managerId: true, consent: true } });
    const responses = await prisma.surveyResponse.findMany({ where: { surveyId: survey.id }, select: { employeeId: true, raterType: true, status: true } });

    const submittedSelf = new Set(responses.filter((r) => r.raterType === "self" && r.status === "submitted").map((r) => r.employeeId));
    const submittedMgr = new Set(responses.filter((r) => r.raterType === "manager" && r.status === "submitted").map((r) => r.employeeId));

    const byDeptMap = new Map<string, { dept: string; n: number; self: number; mgr: number; mgrEligible: number }>();
    for (const e of employees) {
      const key = e.department || "—";
      const row = byDeptMap.get(key) || { dept: key, n: 0, self: 0, mgr: 0, mgrEligible: 0 };
      row.n++;
      if (submittedSelf.has(e.id)) row.self++;
      if (e.managerId) { row.mgrEligible++; if (submittedMgr.has(e.id)) row.mgr++; }
      byDeptMap.set(key, row);
    }
    const byDept = [...byDeptMap.values()].map((r) => ({
      d: r.dept, n: r.n,
      self: r.n ? Math.round((r.self / r.n) * 100) : 0,
      mgr: r.mgrEligible ? Math.round((r.mgr / r.mgrEligible) * 100) : 0,
    })).sort((a, b) => a.self - b.self);

    const totalN = employees.length;
    const mgrEligible = employees.filter((e) => e.managerId).length;
    const totals = {
      selfPct: totalN ? Math.round((submittedSelf.size / totalN) * 100) : 0,
      mgrPct: mgrEligible ? Math.round((submittedMgr.size / mgrEligible) * 100) : 0,
      invited: totalN,
      status: survey.status,
    };
    return NextResponse.json({ byDept, totals });
  });
}
