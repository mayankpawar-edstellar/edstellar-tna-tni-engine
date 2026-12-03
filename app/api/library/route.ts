import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, platformDb, currentTenant } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, ForbiddenError } from "@/lib/auth/scope";
import { isFullAccess } from "@/lib/auth/rbac";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ensureDraftVersion } from "@/lib/framework/build";
import { readStats } from "@/lib/framework/sources";
import { cfStats, cfDetectedLine, type CfTables } from "@/lib/framework/tables";
import { publishedItems, publishedByIds, frameworkIndex, matchItem, copyCompetency, copySkill, libraryCfTables, mergeCfTables } from "@/lib/library/store";
import { appliesTo, clampLevel, cleanCrit, type SubmissionPayload } from "@/lib/library/types";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Edstellar competency & skills library — the organisation side.
//  GET  → published library items (each marked in-framework / similar / suggested for the org's
//         industry), library updates available for items copied earlier, and this org's submissions.
//  POST add         { ids[] }              Draft: copy items into the framework (snapshots). Locked:
//                                          each becomes a Pending framework amendment for the HR Head.
//  POST addSuggested { items[{ id, roles[{ roleId, level }] }] }  Draft: add suggested items and map them to roles.
//  POST applyUpdate { competencyId }       Draft: refresh a copied competency to the library's latest version.
//  POST usePack     { ids[] }              Apply library items as (or on top of) the competency-framework source.
//  POST submit      { itemType, itemId, note? } Offer one of the org's own items to the Edstellar library.
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), ids: z.array(z.string()).min(1).max(300) }),
  z.object({ action: z.literal("applyUpdate"), competencyId: z.string().min(1) }),
  z.object({ action: z.literal("addSuggested"), items: z.array(z.object({ id: z.string(), roles: z.array(z.object({ roleId: z.string(), level: z.coerce.number().int().min(1).max(4) })).max(200) })).min(1).max(100) }),
  z.object({ action: z.literal("usePack"), ids: z.array(z.string()).min(1).max(500) }),
  z.object({ action: z.literal("submit"), itemType: z.enum(["competency", "skill"]), itemId: z.string().min(1), note: z.string().max(1000).optional() }),
]);

export async function GET() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const { tenantId } = await currentTenant();
    const [items, idx, submissions, comps] = await Promise.all([
      publishedItems(),
      frameworkIndex(org.id),
      platformDb().librarySubmission.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 100 }),
      prisma.competency.findMany({ where: { organisationId: org.id, retired: false, libraryItemId: { not: null } }, select: { id: true, name: true, libraryItemId: true, libraryVersion: true } }),
    ]);
    const byId = new Map(items.map((i) => [i.id, i]));
    const updates = comps
      .map((c) => ({ c, lib: byId.get(c.libraryItemId!) }))
      .filter(({ c, lib }) => lib && lib.version > (c.libraryVersion ?? 0))
      .map(({ c, lib }) => ({ competencyId: c.id, name: c.name, from: c.libraryVersion ?? 0, to: lib!.version }));
    return NextResponse.json({
      industry: org.industry,
      items: items.map((i) => {
        const match = matchItem(i, idx);
        return { ...i, match, forIndustry: i.scope === "industry" && appliesTo(i, org.industry), suggested: !match && i.scope === "industry" && appliesTo(i, org.industry) };
      }),
      updates,
      submissions: submissions.map((s) => ({ id: s.id, kind: s.kind, name: s.name, status: s.status, submittedByName: s.submittedByName, createdAt: s.createdAt.toISOString(), decidedAt: s.decidedAt?.toISOString() ?? null, decisionNote: s.decisionNote, sourceItemId: s.sourceItemId })),
    });
  });
}

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const d = parsed.data;
    const current = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
    const locked = current?.status === "locked";

    // ------------------------------------------------------------------ add (copy into the framework)
    if (d.action === "add") {
      const items = await publishedByIds([...new Set(d.ids)]);
      if (!items.length) return NextResponse.json({ error: t("Those library items are not available.") }, { status: 404 });

      if (locked) {
        // A locked framework only changes through an amendment (BRD §11.5).
        if (!isFullAccess(user.role) && !["PROGRAM_ADMIN", "HR_HEAD", "FACILITATOR"].includes(user.role)) throw new ForbiddenError(tx("Only an admin, the Programme Admin, HR Head or a Facilitator can propose a framework amendment."));
        const idx = await frameworkIndex(org.id);
        let proposed = 0;
        const skipped: { name: string; reason: string }[] = [];
        for (const it of items) {
          const m = matchItem(it, idx);
          if (m?.state === "in") { skipped.push({ name: it.name, reason: t("Already in the framework") }); continue; }
          const dupe = await prisma.frameworkAmendment.findFirst({ where: { organisationId: org.id, status: "Pending", itemName: { equals: it.name, mode: "insensitive" } } });
          if (dupe) { skipped.push({ name: it.name, reason: t("Already proposed") }); continue; }
          const a = await prisma.frameworkAmendment.create({
            data: {
              organisationId: org.id, itemName: it.name, itemType: it.kind, libraryItemId: it.id, source: `Edstellar library (v${it.version})`,
              requiredLevel: it.suggestedLevel, criticality: it.suggestedCrit, proposedByName: user.name,
            },
          });
          await logActivity({ actor: user, category: "Framework", action: `Proposed framework amendment "${it.name}" from the Edstellar library`, entityType: "FrameworkAmendment", entityId: a.id, after: { status: "Pending", itemType: it.kind } });
          proposed++;
        }
        if (proposed) await notify({ event: "framework.amendment.proposed", title: `${proposed} library item${proposed === 1 ? "" : "s"} proposed for the framework`, body: "Proposed from the Edstellar library. Review them in Framework → Governance.", recipientRoles: ["HR_HEAD"], link: "framework" });
        return NextResponse.json({ ok: true, locked: true, added: 0, proposed, skipped });
      }

      assertCan(user, "framework.authoring", "E");
      const version = (await ensureDraftVersion(org.id)).version;
      let added = 0;
      const skipped: { name: string; reason: string }[] = [];
      const names: string[] = [];
      for (const it of items) {
        const r = it.kind === "competency" ? await copyCompetency(org.id, it, version) : await copySkill(org.id, it, version, user.name);
        if (!r.ok) { skipped.push({ name: it.name, reason: t(r.reason) }); continue; }
        added++; names.push(it.name);
        await logActivity({ actor: user, category: "Framework", action: `${r.reinstated ? "Reinstated" : "Added"} ${it.kind} "${it.name}" from the Edstellar library (v${it.version})`, entityType: it.kind === "skill" ? "Skill" : "Competency", entityId: r.id, after: { libraryItemId: it.id, requiredLevel: it.suggestedLevel, criticality: it.suggestedCrit } });
      }
      return NextResponse.json({ ok: true, added, proposed: 0, skipped, note: added ? t("Map each new item to the roles that need it.") : undefined });
    }

    // ------------------------------------------------------------------ addSuggested (items + role mappings)
    if (d.action === "addSuggested") {
      assertCan(user, "framework.authoring", "E");
      if (locked) return NextResponse.json({ error: t("The framework is locked — propose library items as amendments instead.") }, { status: 409 });
      const version = (await ensureDraftVersion(org.id)).version;
      const items = new Map((await publishedByIds(d.items.map((x) => x.id))).map((i) => [i.id, i]));
      const roleIds = new Set((await prisma.role.findMany({ where: { organisationId: org.id }, select: { id: true } })).map((r) => r.id));
      let added = 0, mapped = 0;
      const skipped: { name: string; reason: string }[] = [];
      for (const pick of d.items) {
        const it = items.get(pick.id);
        if (!it) continue;
        const r = it.kind === "competency" ? await copyCompetency(org.id, it, version) : await copySkill(org.id, it, version, user.name);
        if (!r.ok) { skipped.push({ name: it.name, reason: t(r.reason) }); continue; }
        added++;
        const rows = pick.roles.filter((x) => roleIds.has(x.roleId));
        if (rows.length) {
          mapped += it.kind === "competency"
            ? (await prisma.roleCompetency.createMany({ data: rows.map((x) => ({ roleId: x.roleId, competencyId: r.id, requiredLevel: x.level })), skipDuplicates: true })).count
            : (await prisma.roleSkill.createMany({ data: rows.map((x) => ({ roleId: x.roleId, skillId: r.id, requiredLevel: x.level })), skipDuplicates: true })).count;
          if (it.kind === "skill") await prisma.skill.update({ where: { id: r.id }, data: { sourceRoles: rows.length, typicalRequired: Math.max(...rows.map((x) => x.level)) } });
        }
        await logActivity({ actor: user, category: "Framework", action: `Added suggested ${it.kind} "${it.name}" from the Edstellar library, mapped to ${rows.length} role${rows.length === 1 ? "" : "s"}`, entityType: it.kind === "skill" ? "Skill" : "Competency", entityId: r.id, after: { libraryItemId: it.id, roles: rows.length } });
      }
      return NextResponse.json({ ok: true, added, mapped, skipped });
    }

    // ------------------------------------------------------------------ applyUpdate
    if (d.action === "applyUpdate") {
      assertCan(user, "framework.authoring", "E");
      if (locked) return NextResponse.json({ error: t("The framework is locked. Unlock & new version to take a library update.") }, { status: 409 });
      const comp = await prisma.competency.findFirst({ where: { id: d.competencyId, organisationId: org.id }, include: { statements: { orderBy: { order: "asc" } } } });
      if (!comp?.libraryItemId) return NextResponse.json({ error: t("That competency did not come from the library.") }, { status: 400 });
      const [lib] = await publishedByIds([comp.libraryItemId]);
      if (!lib) return NextResponse.json({ error: t("The library item is no longer published.") }, { status: 404 });
      await prisma.competency.update({ where: { id: comp.id }, data: { definition: lib.definition || comp.definition, definitionMissing: !lib.definition && comp.definitionMissing, category: lib.category ?? comp.category, libraryVersion: lib.version, isModified: true } });
      if (lib.statements.length) {
        await prisma.competencyStatement.deleteMany({ where: { competencyId: comp.id } });
        await prisma.competencyStatement.createMany({ data: [0, 1, 2].map((i) => ({ competencyId: comp.id, order: i, text: lib.statements[i] || comp.statements[i]?.text || "", placeholder: !lib.statements[i] && !!comp.statements[i]?.placeholder })) });
      }
      await logActivity({ actor: user, category: "Framework", action: `Updated "${comp.name}" to Edstellar library v${lib.version}`, entityType: "Competency", entityId: comp.id, before: { libraryVersion: comp.libraryVersion, definition: comp.definition, statements: comp.statements.map((s) => s.text) }, after: { libraryVersion: lib.version, definition: lib.definition, statements: lib.statements } });
      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------ usePack (framework source)
    if (d.action === "usePack") {
      assertCan(user, "framework.import", "F");
      const items = await publishedByIds([...new Set(d.ids)]);
      if (!items.length) return NextResponse.json({ error: t("Those library items are not available.") }, { status: 404 });
      const batch = await prisma.importBatch.findUnique({ where: { organisationId_source: { organisationId: org.id, source: "competencyFramework" } } });
      const st = readStats(batch?.statsJson) as Record<string, unknown>;
      // On top of an applied upload the library items are appended (the upload's rows win).
      const base = batch?.status === "applied" && st.tables ? (st.tables as CfTables) : null;
      // Repeat picks accumulate: the uploaded file's name is kept, the library count covers every pick.
      const baseName = base && batch?.method !== "Edstellar library" ? (batch?.fileName || "").replace(/ \+ Edstellar library \(\d+ items?\)$/, "") || null : null;
      const tables = mergeCfTables(base, libraryCfTables(items));
      const stats = cfStats(tables);
      const libIds = [...new Set([...(base && Array.isArray(st.libraryItemIds) ? (st.libraryItemIds as string[]) : []), ...items.map((i) => i.id)])];
      const fileName = `${baseName ? `${baseName} + ` : ""}Edstellar library (${libIds.length} item${libIds.length === 1 ? "" : "s"})`;
      const statsJson = JSON.stringify({ ...(base ? st : {}), tables, stats, mode: "structured", appliedAt: new Date().toISOString(), libraryItemIds: libIds });
      const saved = batch
        ? await prisma.importBatch.update({ where: { id: batch.id }, data: { status: "applied", method: baseName ? batch.method : "Edstellar library", fileName, statsJson } })
        : await prisma.importBatch.create({ data: { organisationId: org.id, source: "competencyFramework", status: "applied", method: "Edstellar library", fileName, statsJson } });
      await logActivity({ actor: user, category: "Data Import", action: `Applied the Edstellar library as the competency framework source${baseName ? ` (added to ${baseName})` : ""}: ${cfDetectedLine(stats)}`, entityType: "ImportBatch", entityId: saved.id, after: stats });
      return NextResponse.json({ ok: true, stats, summary: cfDetectedLine(stats) });
    }

    // ------------------------------------------------------------------ submit (offer back to Edstellar)
    assertCan(user, "framework.authoring", "E");
    const { tenantId } = await currentTenant();
    let name: string, payload: SubmissionPayload;
    if (d.itemType === "competency") {
      const c = await prisma.competency.findFirst({ where: { id: d.itemId, organisationId: org.id }, include: { statements: { orderBy: { order: "asc" } } } });
      if (!c) return NextResponse.json({ error: t("Competency not found") }, { status: 404 });
      if (c.definitionMissing || c.statements.some((s) => s.placeholder)) return NextResponse.json({ error: t("Complete the definition and all three behavioural statements before offering it to the library.") }, { status: 400 });
      name = c.name;
      payload = { definition: c.definition, category: c.category, domain: null, statements: c.statements.map((s) => s.text), suggestedLevel: clampLevel(c.requiredLevel), suggestedCrit: cleanCrit(c.criticality), industries: org.industry ? [org.industry] : [] };
    } else {
      const s = await prisma.skill.findFirst({ where: { id: d.itemId, organisationId: org.id }, include: { domain: true } });
      if (!s) return NextResponse.json({ error: t("Skill not found") }, { status: 404 });
      name = s.name;
      payload = { definition: null, category: null, domain: s.domain?.name ?? null, statements: [], suggestedLevel: clampLevel(s.typicalRequired), suggestedCrit: cleanCrit(s.criticality ?? s.domain?.criticality), industries: org.industry ? [org.industry] : [] };
    }
    const dupe = await platformDb().librarySubmission.findFirst({ where: { tenantId, sourceItemId: d.itemId, status: "pending" } });
    if (dupe) return NextResponse.json({ error: t("This item is already waiting for Edstellar's review.") }, { status: 409 });
    const sub = await platformDb().librarySubmission.create({
      data: { tenantId, orgName: org.name, orgIndustry: org.industry, kind: d.itemType, name, payloadJson: JSON.stringify(payload), note: d.note?.trim() || null, submittedByName: user.name, submittedByEmail: user.email, sourceItemId: d.itemId },
    });
    await logActivity({ actor: user, category: "Framework", action: `Offered ${d.itemType} "${name}" to the Edstellar library`, entityType: d.itemType === "skill" ? "Skill" : "Competency", entityId: d.itemId, after: { submissionId: sub.id } });
    return NextResponse.json({ ok: true, id: sub.id });
  });
}
