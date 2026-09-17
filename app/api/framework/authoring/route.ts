import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { ensureDraftVersion } from "@/lib/framework/build";
import type { SessionUser } from "@/lib/auth/session";

// All framework authoring (add/retire skills & competencies, domain taxonomy, file-into-domain).
// Draft-gated (BRD §11.5): unavailable once the framework is locked. Audited.
const schema = z.object({ action: z.string(), payload: z.record(z.string(), z.any()).optional() }).passthrough();

async function assertDraft(organisationId: string) {
  const v = await prisma.frameworkVersion.findFirst({ where: { organisationId, current: true } });
  if (v && v.status === "locked") {
    throw Object.assign(new Error("Framework is locked. Routine authoring is Draft-only (BRD §11.5)."), { httpStatus: 409 });
  }
  return ensureDraftVersion(organisationId);
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.authoring", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete organisation setup first." }, { status: 400 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const { action } = parsed.data;
    const p = (parsed.data.payload || {}) as Record<string, unknown>;

    try {
      await assertDraft(org.id);
    } catch (e) {
      const err = e as { message: string; httpStatus?: number };
      return NextResponse.json({ error: err.message }, { status: err.httpStatus || 409 });
    }

    const S = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
    const N = (k: string, d = 3) => (Number.isFinite(Number(p[k])) ? Number(p[k]) : d);

    switch (action) {
      case "addSkill": {
        if (!S("name")) return bad("Skill name required");
        let domainId: string | null = null;
        if (S("domain")) {
          const dom = await prisma.domain.upsert({
            where: { organisationId_name: { organisationId: org.id, name: S("domain") } },
            update: {}, create: { organisationId: org.id, name: S("domain") },
          });
          domainId = dom.id;
        }
        const skill = await prisma.skill.upsert({
          where: { organisationId_name: { organisationId: org.id, name: S("name") } },
          update: { manuallyAdded: true, retired: false, domainId, criticality: S("criticality") || "C2", typicalRequired: N("requiredLevel") },
          create: { organisationId: org.id, name: S("name"), domainId, manuallyAdded: true, criticality: S("criticality") || "C2", typicalRequired: N("requiredLevel") },
        });
        await log(user, `Added skill "${skill.name}"`, "Skill", skill.id);
        return NextResponse.json({ ok: true, id: skill.id });
      }
      case "retireSkill": {
        const skill = await prisma.skill.update({ where: { id: S("skillId") }, data: { retired: true } });
        await log(user, `Retired skill "${skill.name}"`, "Skill", skill.id);
        return NextResponse.json({ ok: true });
      }
      case "addCompetency": {
        if (!S("name")) return bad("Competency name required");
        const comp = await prisma.competency.upsert({
          where: { organisationId_name: { organisationId: org.id, name: S("name") } },
          update: { manuallyAdded: true, retired: false, criticality: S("criticality") || "C2", requiredLevel: N("requiredLevel") },
          create: { organisationId: org.id, name: S("name"), manuallyAdded: true, criticality: S("criticality") || "C2", requiredLevel: N("requiredLevel"), definition: S("definition") || null, category: S("category") || null },
        });
        const statements = Array.isArray(p.statements) ? (p.statements as string[]).filter(Boolean) : [];
        if (statements.length) {
          await prisma.competencyStatement.deleteMany({ where: { competencyId: comp.id } });
          await prisma.competencyStatement.createMany({ data: statements.map((t, i) => ({ competencyId: comp.id, order: i, text: t })) });
        }
        await log(user, `Added competency "${comp.name}"`, "Competency", comp.id);
        return NextResponse.json({ ok: true, id: comp.id });
      }
      case "retireCompetency": {
        const comp = await prisma.competency.update({ where: { id: S("competencyId") }, data: { retired: true } });
        await log(user, `Retired competency "${comp.name}"`, "Competency", comp.id);
        return NextResponse.json({ ok: true });
      }
      case "addDomain": {
        if (!S("name")) return bad("Domain name required");
        const dom = await prisma.domain.upsert({
          where: { organisationId_name: { organisationId: org.id, name: S("name") } },
          update: { knowledgeArea: S("knowledgeArea") || undefined },
          create: { organisationId: org.id, name: S("name"), knowledgeArea: S("knowledgeArea") || null },
        });
        await log(user, `Added domain "${dom.name}"`, "Domain", dom.id);
        return NextResponse.json({ ok: true, id: dom.id });
      }
      case "renameDomain": {
        const dom = await prisma.domain.update({ where: { id: S("domainId") }, data: { name: S("name") } });
        await log(user, `Renamed domain to "${dom.name}"`, "Domain", dom.id);
        return NextResponse.json({ ok: true });
      }
      case "setDomainKA": {
        const dom = await prisma.domain.update({ where: { id: S("domainId") }, data: { knowledgeArea: S("knowledgeArea") } });
        return NextResponse.json({ ok: true, id: dom.id });
      }
      case "removeDomain": {
        const count = await prisma.skill.count({ where: { domainId: S("domainId"), retired: false } });
        if (count > 0) return bad("Empty the domain before removing it.");
        await prisma.domain.delete({ where: { id: S("domainId") } });
        await log(user, `Removed empty domain`, "Domain", S("domainId"));
        return NextResponse.json({ ok: true });
      }
      case "fileSkill": {
        const skill = await prisma.skill.update({ where: { id: S("skillId") }, data: { domainId: S("domainId") } });
        await log(user, `Filed skill "${skill.name}" into a domain`, "Skill", skill.id);
        return NextResponse.json({ ok: true });
      }
      default:
        return bad("Unknown action");
    }
  });
}

function bad(msg: string) {
  return NextResponse.json({ error: msg }, { status: 400 });
}
async function log(user: SessionUser, action: string, entityType: string, entityId: string) {
  await logActivity({ actor: user, category: "Framework", action, entityType, entityId });
}
