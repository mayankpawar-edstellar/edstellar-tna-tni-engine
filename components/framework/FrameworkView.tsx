import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { modeConfigured } from "@/lib/ai/provider";
import { stepControl } from "@/lib/ai/governance";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";
import { FrameworkClient, type FwData } from "@/components/framework/FrameworkClient";

export async function FrameworkView() {
  const user = await requireUser();
  const org = await getActiveOrg();

  if (!org || !org.setupComplete) {
    return (
      <>
        <PageHeader title="Framework" subtitle="The reference spine — ingested from job descriptions and the competency framework." />
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>Complete setup and import first</div>
          <div>The framework is built from the Job Descriptions and competency framework you import.</div>
          <Link href="/setup" className="btn" style={{ marginTop: 10, textDecoration: "none" }}><Icon name="building" size={15} style={{ verticalAlign: -3, marginRight: 6 }} /> Go to Setup</Link>
        </div>
      </>
    );
  }

  // AI governance (BRD §10.4): the JD-parsing step's effective control in the selected mode.
  const ai = await stepControl("JD parsing");
  const [version, versions, domains, skills, competencies, roles, flags, employees] = await Promise.all([
    prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } }),
    prisma.frameworkVersion.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.domain.findMany({ where: { organisationId: org.id }, orderBy: { rank: "asc" }, include: { _count: { select: { skills: true } } } }),
    prisma.skill.findMany({ where: { organisationId: org.id, retired: false }, include: { domain: true, roleSkills: { include: { role: true } } }, orderBy: { name: "asc" } }),
    prisma.competency.findMany({ where: { organisationId: org.id, retired: false }, include: { statements: { orderBy: { order: "asc" } } }, orderBy: { name: "asc" } }),
    prisma.role.findMany({ where: { organisationId: org.id }, include: { roleSkills: { include: { skill: true } }, roleCompetencies: { include: { competency: true } } }, orderBy: { title: "asc" } }),
    prisma.flagQueueItem.findMany({ where: { organisationId: org.id, status: "open" }, orderBy: { createdAt: "asc" } }),
    prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { fullName: true, jobRole: true, department: true, jobLevel: true }, orderBy: { fullName: "asc" } }),
  ]);
  const headByRole = new Map<string, number>();
  employees.forEach((e) => headByRole.set(e.jobRole, (headByRole.get(e.jobRole) || 0) + 1));

  const data: FwData = {
    hasFramework: skills.length > 0,
    locked: version?.status === "locked",
    version: version?.version ?? null,
    aiConfigured: ai.control !== "Manual" && modeConfigured(ai.mode),
    aiMode: ai.mode,
    aiControl: ai.control,
    canBuild: can(user.role, "framework.build", "F"),
    canAuthor: can(user.role, "framework.authoring", "E"),
    canLock: can(user.role, "framework.lock", "A"),
    jdReady: !!(await prisma.importBatch.findFirst({ where: { organisationId: org.id, source: "jd", status: "applied" } })),
    cfReady: !!(await prisma.importBatch.findFirst({ where: { organisationId: org.id, source: "competencyFramework", status: "applied" } })),
    versions: versions.map((v) => ({ version: v.version, status: v.status, lockedByName: v.lockedByName, lockedAt: v.lockedAt ? v.lockedAt.toISOString().slice(0, 10) : null, note: v.note })),
    domains: domains.map((d) => ({ id: d.id, name: d.name, knowledgeArea: d.knowledgeArea, count: d._count.skills })),
    skills: skills.map((s) => ({
      id: s.id, name: s.name, domainId: s.domainId, domainName: s.domain?.name ?? null,
      knowledgeArea: s.domain?.knowledgeArea ?? null, criticality: s.criticality,
      typicalRequired: s.typicalRequired ?? null, manuallyAdded: s.manuallyAdded,
      roles: s.roleSkills.map((rs) => ({ role: rs.role.title, level: rs.requiredLevel })).sort((a, b) => b.level - a.level),
      minRequired: s.roleSkills.length ? Math.min(...s.roleSkills.map((rs) => rs.requiredLevel)) : (s.typicalRequired ?? null),
      people: s.roleSkills.reduce((n, rs) => n + (headByRole.get(rs.role.title) || 0), 0),
    })),
    employees: employees.map((e) => ({ name: e.fullName, role: e.jobRole, dept: e.department, level: e.jobLevel })),
    unfiled: skills.filter((s) => !s.domainId).map((s) => ({ id: s.id, name: s.name, typicalRequired: s.typicalRequired ?? 3 })),
    competencies: competencies.map((c) => ({ id: c.id, name: c.name, category: c.category, criticality: c.criticality, requiredLevel: c.requiredLevel, manuallyAdded: c.manuallyAdded, statements: c.statements.map((st) => st.text) })),
    roles: roles.map((r) => ({
      id: r.id, title: r.title, department: r.department, jobLevel: r.jobLevel, type: r.type,
      skills: r.roleSkills.map((rs) => ({ name: rs.skill.name, level: rs.requiredLevel })).sort((a, b) => b.level - a.level),
      comps: r.roleCompetencies.map((rc) => ({ name: rc.competency.name, level: rc.requiredLevel })).sort((a, b) => b.level - a.level),
    })),
    flags: flags.map((f) => ({ id: f.id, item: f.item, issue: f.issue, kind: f.kind, options: JSON.parse(f.optionsJson) as string[] })),
  };

  return <FrameworkClient data={data} />;
}
