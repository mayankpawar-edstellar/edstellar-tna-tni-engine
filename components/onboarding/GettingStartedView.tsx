import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { mailConfigured } from "@/lib/mail";
import { GettingStartedClient } from "@/components/onboarding/GettingStartedClient";

// Super Admin / Admin onboarding checklist: admins → setup → job titles → employees → competencies.
export async function GettingStartedView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return null;
  const [admins, roles, employees, invited, active, competencies, skills, batches, fw] = await Promise.all([
    prisma.user.findMany({ where: { role: { in: ["SUPER_ADMIN", "ADMIN"] }, isPlatformStaff: false }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, email: true, role: true, status: true } }),
    prisma.role.findMany({ where: { organisationId: org.id }, orderBy: { title: "asc" }, select: { id: true, title: true, department: true, jobLevel: true, _count: { select: { roleSkills: true, roleCompetencies: true } } } }),
    prisma.employee.count({ where: { organisationId: org.id, active: true } }),
    prisma.user.count({ where: { status: "Invited", isPlatformStaff: false } }),
    prisma.user.count({ where: { status: "Active", isPlatformStaff: false } }),
    prisma.competency.count({ where: { organisationId: org.id } }),
    prisma.skill.count({ where: { organisationId: org.id } }),
    prisma.importBatch.findMany({ where: { organisationId: org.id }, select: { source: true, status: true, method: true } }),
    prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true }, select: { status: true } }),
  ]);
  const batch = (s: string) => batches.find((b) => b.source === s);
  const bands = await prisma.jobLevelBand.findMany({ where: { organisationId: org.id }, orderBy: { rank: "asc" }, select: { code: true, name: true } });
  return (
    <GettingStartedClient
      me={{ role: user.role, isStaff: !!user.isPlatformStaff }}
      orgName={org.name}
      setupComplete={org.setupComplete}
      admins={admins}
      roles={roles.map((r) => ({ id: r.id, title: r.title, department: r.department, jobLevel: r.jobLevel, mapped: r._count.roleSkills + r._count.roleCompetencies }))}
      bands={bands}
      employees={{ count: employees, method: batch("employeeMaster")?.method ?? null, invited, active }}
      competencies={{ count: competencies, skills, cfApplied: batch("competencyFramework")?.status === "applied", jdApplied: batch("jd")?.status === "applied" }}
      frameworkLocked={fw?.status === "locked"}
      mailOn={mailConfigured()}
    />
  );
}
