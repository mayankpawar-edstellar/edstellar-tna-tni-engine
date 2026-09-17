import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";

// Deploy the survey: status → live, and notify employees + their managers (BRD §9.1).
export async function POST() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete setup first." }, { status: 400 });

    const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
    if (!survey) return NextResponse.json({ error: "Configure the survey first." }, { status: 409 });

    const empCount = await prisma.employee.count({ where: { organisationId: org.id, active: true, consent: true } });
    if (empCount === 0) return NextResponse.json({ error: "No consented employees to survey. Import employees first." }, { status: 409 });

    await prisma.survey.update({ where: { id: survey.id }, data: { status: "live", opensAt: survey.opensAt ?? new Date() } });

    await notify({ event: "survey.invite.self", title: "Your self-assessment is ready", recipientRoles: ["EMPLOYEE"], body: "Rate your proficiency for your role." });
    await notify({ event: "survey.invite.manager", title: "Team assessments are open", recipientRoles: ["MANAGER", "DEPT_HEAD"], body: "Rate each of your direct reports." });
    await logActivity({ actor: user, category: "Survey", action: `Deployed survey to ${empCount} employees and their managers`, entityType: "Survey", entityId: survey.id });

    return NextResponse.json({ ok: true, invited: empCount });
  });
}
