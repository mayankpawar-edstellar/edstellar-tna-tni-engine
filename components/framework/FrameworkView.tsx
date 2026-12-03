import Link from "next/link";
import { prisma, platformDb } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { modeConfigured } from "@/lib/ai/provider";
import { stepControl } from "@/lib/ai/governance";
import { critOf, bandLabel } from "@/lib/rules";
import { readProvenance } from "@/lib/framework/build";
import { loadSources } from "@/lib/framework/sources";
import { versionLabel, UNCATEGORISED } from "@/lib/framework/tables";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";
import { FrameworkClient, type FwData } from "@/components/framework/FrameworkClient";
import { isFullAccess } from "@/lib/auth/rbac";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

export async function FrameworkView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();

  if (!org || !org.setupComplete) {
    return (
      <>
        <PageHeader title={t("Framework")} subtitle={t("The reference spine — ingested from job descriptions and the competency framework.")} />
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("Complete setup and import first")}</div>
          <div>{t("The framework is built from the Job Descriptions and competency framework you import.")}</div>
          <Link href="/setup" className="btn" style={{ marginTop: 10, textDecoration: "none" }}><Icon name="building" size={15} style={{ verticalAlign: -3, marginRight: 6 }} /> {t("Go to Setup")}</Link>
        </div>
      </>
    );
  }

  // AI governance (BRD §10.4): the JD-parsing step's effective control in the selected mode.
  const ai = await stepControl("JD parsing");
  const [version, versions, domains, allSkills, allComps, roles, flags, employees, bands, amendments, survey, sources] = await Promise.all([
    prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } }),
    prisma.frameworkVersion.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.domain.findMany({ where: { organisationId: org.id }, orderBy: [{ rank: "asc" }, { name: "asc" }], include: { skills: { where: { retired: false }, select: { id: true } } } }),
    prisma.skill.findMany({ where: { organisationId: org.id }, include: { domain: true, roleSkills: { include: { role: true } } }, orderBy: { name: "asc" } }),
    prisma.competency.findMany({ where: { organisationId: org.id }, include: { statements: { orderBy: { order: "asc" } }, roleCompetencies: { include: { role: true } } }, orderBy: { name: "asc" } }),
    prisma.role.findMany({ where: { organisationId: org.id }, include: { roleSkills: true, roleCompetencies: true }, orderBy: { title: "asc" } }),
    prisma.flagQueueItem.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "asc" } }),
    prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { fullName: true, jobRole: true, department: true, jobLevel: true }, orderBy: { fullName: "asc" } }),
    prisma.jobLevelBand.findMany({ where: { organisationId: org.id }, orderBy: { rank: "asc" } }),
    prisma.frameworkAmendment.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.survey.findFirst({ where: { organisationId: org.id }, select: { id: true } }),
    loadSources(org.id),
  ]);
  // Edstellar library: is anything published, and the latest version of each item copied here.
  const libIds = [...new Set([...allSkills, ...allComps].map((x) => x.libraryItemId).filter((x): x is string => !!x))];
  const [libPublished, libRows] = await Promise.all([
    platformDb().libraryItem.count({ where: { status: "published" } }).catch(() => 0),
    libIds.length ? platformDb().libraryItem.findMany({ where: { id: { in: libIds } }, select: { id: true, version: true, status: true } }).catch(() => []) : Promise.resolve([]),
  ]);
  const libLatest = new Map(libRows.filter((r) => r.status === "published").map((r) => [r.id, r.version]));
  const headByRole = new Map<string, number>();
  employees.forEach((e) => { if (e.jobRole) headByRole.set(e.jobRole, (headByRole.get(e.jobRole) || 0) + 1); });
  const skills = allSkills.filter((s) => !s.retired);
  const comps = allComps.filter((c) => !c.retired);
  const domainName = new Map(domains.map((d) => [d.id, d.name]));
  const bandFor = (lv: string | null) => {
    if (!lv) return null;
    const b = bands.find((x) => x.code.toLowerCase() === lv.toLowerCase() || x.name.toLowerCase() === lv.toLowerCase());
    return b ? bandLabel(b.code, b.name) : lv;
  };
  const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
  const sessionStart = version?.createdAt ?? new Date(0);

  const data: FwData = {
    hasFramework: skills.length > 0,
    locked: version?.status === "locked",
    version: version?.version ?? null,
    versionLabel: versionLabel(version?.version, version?.status),
    everLocked: versions.some((v) => v.status === "locked" || !!v.lockedAt),
    surveyExists: !!survey,
    aiConfigured: ai.control !== "Manual" && modeConfigured(ai.mode),
    aiMode: ai.mode,
    aiControl: ai.control,
    canBuild: can(user.role, "framework.build", "F"),
    canAuthor: can(user.role, "framework.authoring", "E"),
    canResolve: can(user.role, "framework.edit", "E"),
    canLock: can(user.role, "framework.lock", "A"),
    canPropose: isFullAccess(user.role) || ["PROGRAM_ADMIN", "HR_HEAD", "FACILITATOR"].includes(user.role),
    libraryEnabled: libPublished > 0,
    sources: {
      setupComplete: org.setupComplete,
      employee: sources.employee,
      jd: { status: sources.jd.status, fileName: sources.jd.fileName, stats: sources.jd.stats, mode: sources.jd.mode },
      cf: { status: sources.cf.status, fileName: sources.cf.fileName, stats: sources.cf.stats, mode: sources.cf.mode },
    },
    versions: versions.map((v) => ({
      id: v.id, version: v.version, status: v.status, current: v.current, lockedByName: v.lockedByName, lockedByRole: v.lockedByRole,
      date: day(v.lockedAt ?? v.createdAt), note: v.note, unlockReason: v.unlockReason,
    })),
    domains: domains.map((d) => ({ id: d.id, name: d.name, knowledgeArea: d.knowledgeArea || d.name, criticality: d.criticality || "C2", count: d.skills.length })),
    skills: skills.map((s) => {
      const c = critOf(s.criticality, s.domain?.criticality);
      const prov = readProvenance(s.provenanceJson);
      return {
        id: s.id, name: s.name, domainId: s.domainId, domainName: s.domain?.name ?? UNCATEGORISED,
        knowledgeArea: s.domain?.knowledgeArea || s.domain?.name || null, criticality: c.crit, ownCriticality: s.criticality, critDefaulted: c.defaulted,
        typicalRequired: s.typicalRequired ?? null, manuallyAdded: s.manuallyAdded, proposedByAi: s.proposedByAi, confirmed: s.confirmed,
        roles: s.roleSkills.map((rs) => ({ role: rs.role.title, level: rs.requiredLevel })).sort((a, b) => b.level - a.level || a.role.localeCompare(b.role)),
        people: s.roleSkills.reduce((n, rs) => n + (headByRole.get(rs.role.title) || 0), 0),
        addedInVersion: s.addedInVersion,
        fromLibrary: !!s.libraryItemId,
        provenance: { source: prov.source ?? null, sourceJds: prov.sourceJds?.length ? prov.sourceJds : s.manuallyAdded ? [] : s.roleSkills.map((rs) => rs.role.title).sort(), canonicalisedFrom: prov.canonicalisedFrom ?? [], confirmedBy: prov.confirmedBy ?? null, amendment: prov.amendment ?? null },
      };
    }),
    employees: employees.map((e) => ({ name: e.fullName, role: e.jobRole ?? "—", dept: e.department ?? "—", level: e.jobLevel ?? "—" })),
    unfiled: skills.filter((s) => !s.domainId || s.domain?.name === UNCATEGORISED).map((s) => ({ id: s.id, name: s.name, typicalRequired: s.typicalRequired ?? null, jds: s.roleSkills.length })),
    competencies: comps.map((c) => ({
      id: c.id, name: c.name, definition: c.definitionMissing ? null : c.definition, definitionMissing: c.definitionMissing, category: c.category,
      criticality: c.criticality, requiredLevel: c.requiredLevel, manuallyAdded: c.manuallyAdded, addedInVersion: c.addedInVersion,
      statements: c.statements.map((st) => ({ text: st.text, placeholder: st.placeholder })),
      roles: c.roleCompetencies.map((rc) => ({ role: rc.role.title, level: rc.requiredLevel })).sort((a, b) => b.level - a.level || a.role.localeCompare(b.role)),
      library: c.libraryItemId ? { version: c.libraryVersion ?? 0, latest: libLatest.get(c.libraryItemId) ?? null } : null,
    })),
    roles: roles.map((r) => ({
      id: r.id, title: r.title, roleCode: r.roleCode, department: r.department, jobLevel: r.jobLevel, levelLabel: bandFor(r.jobLevel), type: r.type,
      skills: r.roleSkills.map((rs) => ({ id: rs.skillId, level: rs.requiredLevel })),
      comps: r.roleCompetencies.map((rc) => ({ id: rc.competencyId, level: rc.requiredLevel })),
    })),
    bands: bands.map((b) => ({ code: b.code, label: bandLabel(b.code, b.name) })),
    flags: flags.filter((f) => f.status === "open").map((f) => ({
      id: f.id, item: f.item, issue: f.issue, kind: f.kind, options: JSON.parse(f.optionsJson) as string[], source: f.source, suggestedAction: f.suggestedAction,
      payload: (() => { try { return f.payloadJson ? JSON.parse(f.payloadJson) : {}; } catch { return {}; } })(),
    })),
    resolved: flags.filter((f) => f.status === "resolved" && (f.resolvedAt ?? f.createdAt) >= sessionStart).reverse().map((f) => ({
      id: f.id, item: f.item, kind: f.kind, resolution: f.resolution, resolvedByName: f.resolvedByName, resolvedAt: f.resolvedAt ? f.resolvedAt.toISOString().slice(0, 16).replace("T", " ") : null,
    })),
    kpis: {
      jds: sources.jd.stats?.jdsParsed ?? roles.length,
      proposed: allSkills.filter((s) => s.proposedByAi).length,
      confirmed: allSkills.filter((s) => s.proposedByAi && s.confirmed).length,
      flagged: flags.length,
      open: flags.filter((f) => f.status === "open").length,
    },
    changes: {
      retired: [
        ...allSkills.filter((s) => s.retired).map((s) => ({ kind: tx("Skill"), name: s.name, domain: s.domain?.name ?? readProvenance(s.provenanceJson).retiredDomain ?? "—", reason: s.retiredReason, by: s.retiredByName, date: day(s.retiredAt) })),
        ...allComps.filter((c) => c.retired).map((c) => ({ kind: tx("Competency"), name: c.name, domain: "—", reason: c.retiredReason, by: c.retiredByName, date: day(c.retiredAt) })),
      ].sort((a, b) => (b.date || "").localeCompare(a.date || "")),
      added: [
        ...skills.filter((s) => s.manuallyAdded).map((s) => ({ kind: tx("Skill"), name: s.name, domain: s.domain?.name ?? UNCATEGORISED, version: s.addedInVersion })),
        ...comps.filter((c) => c.manuallyAdded).map((c) => ({ kind: tx("Competency"), name: c.name, domain: "—", version: c.addedInVersion })),
      ],
    },
    amendments: amendments.map((a) => ({
      id: a.id, itemName: a.itemName, itemType: a.itemType, fromLibrary: !!a.libraryItemId, source: a.source, status: a.status, domainName: a.domainId ? domainName.get(a.domainId) ?? "—" : null,
      requiredLevel: a.requiredLevel, criticality: a.criticality, versionCreated: a.versionCreated, proposedByName: a.proposedByName,
      decidedByName: a.decidedByName, decidedAt: day(a.decidedAt), note: a.note, createdAt: day(a.createdAt)!,
    })),
  };

  return <FrameworkClient data={data} />;
}
