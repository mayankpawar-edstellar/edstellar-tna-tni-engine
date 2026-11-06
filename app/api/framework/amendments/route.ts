import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, ForbiddenError } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";
import { nextMinor, UNCATEGORISED } from "@/lib/framework/tables";

// Mid-cycle framework amendments (BRD v2.1 §6.3 / §6.7): a net-new (Extends) need from the focus
// groups enters the framework through a governed, versioned amendment — the one sanctioned change
// to a locked framework (BRD §11.5).
//  - propose (Programme Admin, HR Head or Facilitator): { itemName, themeId?, source? } → Pending.
//    The focus-group / TNI modules call this for net-new themes; governance has a manual form.
//  - accept (HR Head): requires domain, required level (default L3) and criticality (default C2);
//    adds a skill tagged manually added and raises the MINOR version by one even while locked
//    (v3 → v3.1 → v3.2). Roles named on the theme's cohort get the skill at the required level.
//  - reject (HR Head): stays in the record as a surfaced observation for next cycle's review.
// Accept and reject are both logged.
const schema = z.object({
  action: z.enum(["propose", "accept", "reject"]),
  id: z.string().optional(),
  itemName: z.string().optional(),
  itemType: z.enum(["skill", "competency"]).optional(),
  themeId: z.string().optional(),
  source: z.string().optional(),
  domainId: z.string().optional(),
  requiredLevel: z.coerce.number().int().min(1).max(4).optional(),
  criticality: z.enum(["C1", "C2", "C3", "C4"]).optional(),
  note: z.string().optional(),
});

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ amendments: [] });
    const amendments = await prisma.frameworkAmendment.findMany({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
    return NextResponse.json({ amendments });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete organisation setup first." }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const d = parsed.data;

    // ---------------------------------------------------------------- propose
    if (d.action === "propose") {
      if (!["PROGRAM_ADMIN", "HR_HEAD", "FACILITATOR"].includes(user.role)) throw new ForbiddenError("Only the Programme Admin, HR Head or a Facilitator can propose a framework amendment.");
      const itemName = (d.itemName || "").trim();
      if (!itemName) return NextResponse.json({ error: "Name the net-new need to propose" }, { status: 400 });
      const dupe = await prisma.frameworkAmendment.findFirst({ where: { organisationId: org.id, status: "Pending", itemName: { equals: itemName, mode: "insensitive" } } });
      if (dupe) return NextResponse.json({ ok: true, id: dupe.id, existing: true });
      const theme = d.themeId ? await prisma.theme.findFirst({ where: { id: d.themeId, organisationId: org.id } }) : null;
      const a = await prisma.frameworkAmendment.create({
        data: {
          organisationId: org.id, itemName, itemType: d.itemType || "skill", themeId: theme?.id ?? null,
          source: d.source?.trim() || (theme ? `Focus group theme “${theme.name}”` : "Proposed manually"),
          proposedByName: user.name, note: d.note?.trim() || null,
        },
      });
      await logActivity({ actor: user, category: "Framework", action: `Proposed framework amendment "${itemName}" (${a.source})`, entityType: "FrameworkAmendment", entityId: a.id, after: { status: "Pending" } });
      await notify({ event: "framework.amendment.proposed", title: `Framework amendment proposed: ${itemName}`, body: `${a.source}. Review it in Framework → Governance.`, recipientRoles: ["HR_HEAD"], link: "framework" });
      return NextResponse.json({ ok: true, id: a.id });
    }

    // ---------------------------------------------------------------- accept / reject (HR Head)
    assertCan(user, "framework.lock", "A");
    const a = d.id ? await prisma.frameworkAmendment.findFirst({ where: { id: d.id, organisationId: org.id } }) : null;
    if (!a) return NextResponse.json({ error: "Amendment not found" }, { status: 404 });
    if (a.status !== "Pending") return NextResponse.json({ error: `This amendment is already ${a.status.toLowerCase()}.` }, { status: 409 });

    if (d.action === "reject") {
      await prisma.frameworkAmendment.update({ where: { id: a.id }, data: { status: "Rejected", decidedByName: user.name, decidedAt: new Date(), note: d.note?.trim() || a.note } });
      await logActivity({ actor: user, category: "Framework", action: `Rejected framework amendment "${a.itemName}"`, entityType: "FrameworkAmendment", entityId: a.id, before: { status: "Pending" }, after: { status: "Rejected" }, reason: d.note?.trim() || undefined });
      return NextResponse.json({ ok: true, status: "Rejected" });
    }

    // accept
    if (!d.domainId) return NextResponse.json({ error: "Choose a domain" }, { status: 400 });
    const dom = await prisma.domain.findFirst({ where: { id: d.domainId, organisationId: org.id } });
    if (!dom) return NextResponse.json({ error: "Choose a domain" }, { status: 400 });
    const level = d.requiredLevel ?? 3, crit = d.criticality ?? "C2";
    const existing = await prisma.skill.findFirst({ where: { organisationId: org.id, name: { equals: a.itemName.trim(), mode: "insensitive" } }, include: { domain: true } });
    if (existing && !existing.retired) return NextResponse.json({ error: `That skill already exists in ${existing.domain?.name ?? UNCATEGORISED}` }, { status: 400 });

    const current = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
    if (!current) return NextResponse.json({ error: "Build the framework first." }, { status: 409 });
    const version = nextMinor(current.version);
    const roleLabel = ROLE_META[user.role].label;
    if (current.status === "locked") {
      // Minor version on the locked spine — everything else stays locked.
      await prisma.frameworkVersion.update({ where: { id: current.id }, data: { current: false } });
      await prisma.frameworkVersion.create({
        data: { organisationId: org.id, version, status: "locked", current: true, lockedByName: user.name, lockedByRole: roleLabel, lockedAt: new Date(), note: `Amendment: added “${a.itemName}” (${dom.name}, L${level}, ${crit}) — ${a.source || "mid-cycle amendment"}` },
      });
      await prisma.organisation.update({ where: { id: org.id }, data: { frameworkVersion: version } });
    } else {
      await prisma.frameworkVersion.update({ where: { id: current.id }, data: { version } });
    }

    const data = {
      domainId: dom.id, criticality: crit, typicalRequired: level, manuallyAdded: true, confirmed: true, isModified: true, addedInVersion: version,
      retired: false, retiredReason: null, retiredByName: null, retiredAt: null,
      provenanceJson: JSON.stringify({ source: "Mid-cycle amendment", amendment: `${a.source || "Amendment"} → ${version}`, sourceJds: [], confirmedBy: `${user.name} · ${roleLabel}` }),
    };
    const skill = existing
      ? await prisma.skill.update({ where: { id: existing.id }, data })
      : await prisma.skill.create({ data: { organisationId: org.id, name: a.itemName.trim(), ...data } });

    // Map the skill to the roles named on the theme's cohort (when the theme says).
    let mapped = 0;
    if (a.themeId) {
      const theme = await prisma.theme.findFirst({ where: { id: a.themeId, organisationId: org.id } });
      let titles: string[] = [];
      try { titles = theme?.affectedRolesJson ? (JSON.parse(theme.affectedRolesJson) as string[]) : []; } catch { titles = []; }
      if (titles.length) {
        const roles = await prisma.role.findMany({ where: { organisationId: org.id, title: { in: titles, mode: "insensitive" } }, select: { id: true } });
        if (roles.length) mapped = (await prisma.roleSkill.createMany({ data: roles.map((r) => ({ roleId: r.id, skillId: skill.id, requiredLevel: level })), skipDuplicates: true })).count;
        await prisma.skill.update({ where: { id: skill.id }, data: { sourceRoles: mapped } });
      }
    }

    await prisma.frameworkAmendment.update({
      where: { id: a.id },
      data: { status: "Accepted", domainId: dom.id, requiredLevel: level, criticality: crit, versionCreated: version, decidedByName: user.name, decidedAt: new Date() },
    });
    await logActivity({
      actor: user, category: "Framework",
      action: `Accepted framework amendment "${a.itemName}" — added to ${dom.name} at L${level}, ${crit}; framework ${current.version} → ${version}${mapped ? ` (mapped to ${mapped} role${mapped === 1 ? "" : "s"})` : ""}`,
      entityType: "FrameworkAmendment", entityId: a.id,
      before: { status: "Pending", version: current.version }, after: { status: "Accepted", version, domain: dom.name, requiredLevel: level, criticality: crit },
    });
    await notify({ event: "framework.amendment.accepted", title: `Framework ${version}: "${a.itemName}" added`, body: `Accepted by ${user.name}. The new skill needs a mini-estimate of current level before it enters scoring.`, recipientRoles: ["PROGRAM_ADMIN"], link: "framework" });
    return NextResponse.json({ ok: true, status: "Accepted", version, skillId: skill.id });
  });
}
