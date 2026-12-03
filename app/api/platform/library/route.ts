import { NextResponse } from "next/server";
import { z } from "zod";
import { platformDb } from "@/lib/db/prisma";
import { requireApiStaff, handle } from "@/lib/api";
import { readWorkbook } from "@/lib/framework/workbook";
import { parseCfWorkbook } from "@/lib/framework/tables";
import { itemData, type SeedFile } from "@/lib/library/seed";
import { parseList, toView, type LibraryKind, type LibrarySeedItem, type SubmissionPayload } from "@/lib/library/types";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Edstellar library — staff side (Edstellar portal only).
//  GET                       → every item (any status) + submissions.
//  POST (JSON) save          { id?, kind, ...fields }  create, or edit (a published item's content edit bumps its version)
//  POST (JSON) setStatus     { ids[], status }          draft | published | retired (bulk)
//  POST (JSON) decide        { id, decision, note?, item? }  accept (→ new draft item, or link to an existing one) | reject
//  POST (multipart) import   file = .json (seed format) or .xlsx (Skills Taxonomy + Competency Dictionary)
//                            → new items arrive as drafts; existing names are skipped.
const fields = z.object({
  name: z.string().trim().min(1, tx("Enter a name")).max(200),
  definition: z.string().max(2000).optional().nullable(),
  category: z.string().max(60).optional().nullable(),
  domain: z.string().max(120).optional().nullable(),
  industries: z.array(z.string()).optional(),
  roleTypes: z.array(z.string()).optional(),
  suggestedLevel: z.coerce.number().int().min(1).max(4).optional(),
  suggestedCrit: z.enum(["C1", "C2", "C3", "C4"]).optional(),
  statements: z.array(z.string()).optional(),
  source: z.string().max(200).optional().nullable(),
});
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: z.string().optional(), kind: z.enum(["competency", "skill"]) }).merge(fields),
  z.object({ action: z.literal("setStatus"), ids: z.array(z.string()).min(1).max(1000), status: z.enum(["draft", "published", "retired"]) }),
  z.object({ action: z.literal("decide"), id: z.string(), decision: z.enum(["accept", "reject"]), note: z.string().max(1000).optional() }),
]);

export async function GET() {
  return handle(async () => {
    await requireApiStaff();
    const db = platformDb();
    const [items, subs] = await Promise.all([
      db.libraryItem.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] }),
      db.librarySubmission.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
    ]);
    return NextResponse.json({ items: items.map(toView), submissions: subs.map(subView) });
  });
}

function subView(s: { id: string; tenantId: string; orgName: string; orgIndustry: string | null; kind: string; name: string; payloadJson: string; note: string | null; submittedByName: string; submittedByEmail: string | null; status: string; libraryItemId: string | null; decidedByName: string | null; decidedAt: Date | null; decisionNote: string | null; createdAt: Date }) {
  let payload: SubmissionPayload | null = null;
  try { payload = JSON.parse(s.payloadJson); } catch { payload = null; }
  return { ...s, payloadJson: undefined, payload, decidedAt: s.decidedAt?.toISOString() ?? null, createdAt: s.createdAt.toISOString() };
}

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const staff = await requireApiStaff();
    const db = platformDb();
    const by = `${staff.name} (Edstellar)`;

    // ---------------------------------------------------------------- import (file upload)
    if ((req.headers.get("content-type") || "").startsWith("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ error: t("Choose a file to import.") }, { status: 400 });
      const buf = Buffer.from(await file.arrayBuffer());
      let comps: LibrarySeedItem[] = [], skills: LibrarySeedItem[] = [];
      if (/\.json$/i.test(file.name)) {
        let data: SeedFile;
        try { data = JSON.parse(buf.toString("utf8")); } catch { return NextResponse.json({ error: t("That JSON file could not be read.") }, { status: 400 }); }
        comps = data.competencies || []; skills = data.skills || [];
      } else {
        const sheets = readWorkbook(buf, file.name);
        const cf = sheets ? parseCfWorkbook(sheets) : null;
        if (!cf) return NextResponse.json({ error: t("No Skills Taxonomy (Domain, Skill) or Competency Dictionary (Competency, Definition) sheet was found.") }, { status: 400 });
        skills = cf.taxonomy.map((r) => ({ name: r.skill, domain: r.domain, definition: r.domainDefinition || undefined, suggestedCrit: r.criticality }));
        comps = cf.dictionary.map((r) => ({ name: r.competency, definition: r.definition, category: r.category, statements: r.statements, suggestedCrit: r.criticality }));
      }
      const industry = String(form.get("industry") || "").trim();
      const existing = new Set((await db.libraryItem.findMany({ select: { kind: true, name: true } })).map((r) => `${r.kind}|${r.name.toLowerCase()}`));
      let added = 0, skipped = 0;
      const rows = [...comps.map((c) => itemData("competency", { ...c, industries: c.industries?.length ? c.industries : industry ? [industry] : [] })), ...skills.map((s) => itemData("skill", { ...s, industries: s.industries?.length ? s.industries : industry ? [industry] : [] }))];
      for (const r of rows) {
        if (!r) continue;
        const k = `${r.kind}|${r.name.toLowerCase()}`;
        if (existing.has(k)) { skipped++; continue; }
        await db.libraryItem.create({ data: { ...r, source: r.source === "Edstellar original" ? `Imported from ${file.name}` : r.source, status: "draft", createdByName: by } });
        existing.add(k); added++;
      }
      return NextResponse.json({ ok: true, added, skipped });
    }

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t(parsed.error.issues[0]?.message || "Invalid request") }, { status: 400 });
    const d = parsed.data;

    // ---------------------------------------------------------------- save
    if (d.action === "save") {
      const data = itemData(d.kind as LibraryKind, {
        name: d.name, definition: d.definition ?? undefined, category: d.category ?? undefined, domain: d.domain ?? undefined,
        industries: d.industries, roleTypes: d.roleTypes, suggestedLevel: d.suggestedLevel, suggestedCrit: d.suggestedCrit, statements: d.statements, source: d.source ?? undefined,
      })!;
      if (d.kind === "competency" && JSON.parse(data.statementsJson || "[]").length !== 3) return NextResponse.json({ error: t("A competency needs exactly three behavioural statements.") }, { status: 400 });
      if (d.kind === "skill" && !data.domain) return NextResponse.json({ error: t("Choose the domain the skill is filed under.") }, { status: 400 });
      const clash = await db.libraryItem.findFirst({ where: { kind: d.kind, name: { equals: data.name, mode: "insensitive" }, ...(d.id ? { id: { not: d.id } } : {}) } });
      if (clash) return NextResponse.json({ error: t("The library already has a {kind} called \"{name}\".", { kind: d.kind, name: clash.name }) }, { status: 400 });
      if (!d.id) {
        const it = await db.libraryItem.create({ data: { ...data, status: "draft", createdByName: by, updatedByName: by } });
        return NextResponse.json({ ok: true, id: it.id });
      }
      const prior = await db.libraryItem.findUnique({ where: { id: d.id } });
      if (!prior || prior.kind !== d.kind) return NextResponse.json({ error: t("Item not found") }, { status: 404 });
      // Organisations see "update available" when a published item's content changes.
      const contentKeys = ["name", "definition", "category", "domain", "statementsJson"] as const;
      const changed = contentKeys.some((k) => (prior[k] ?? null) !== (data[k] ?? null));
      await db.libraryItem.update({ where: { id: d.id }, data: { ...data, kind: prior.kind, updatedByName: by, ...(changed && prior.status === "published" ? { version: prior.version + 1 } : {}) } });
      return NextResponse.json({ ok: true, id: d.id, versionBumped: changed && prior.status === "published" });
    }

    // ---------------------------------------------------------------- setStatus (bulk)
    if (d.action === "setStatus") {
      if (d.status === "published") {
        // Publishing needs complete content: a definition, and three statements for competencies.
        const rows = await db.libraryItem.findMany({ where: { id: { in: d.ids } } });
        const bad = rows.filter((r) => !r.definition || (r.kind === "competency" && parseList(r.statementsJson).length !== 3) || (r.kind === "skill" && !r.domain));
        const ok = rows.filter((r) => !bad.includes(r)).map((r) => r.id);
        if (ok.length) await db.libraryItem.updateMany({ where: { id: { in: ok }, status: { not: "published" } }, data: { status: "published", publishedAt: new Date(), updatedByName: by } });
        return NextResponse.json({ ok: true, updated: ok.length, incomplete: bad.map((r) => r.name) });
      }
      const r = await db.libraryItem.updateMany({ where: { id: { in: d.ids } }, data: { status: d.status, updatedByName: by } });
      return NextResponse.json({ ok: true, updated: r.count, incomplete: [] });
    }

    // ---------------------------------------------------------------- decide (submission review)
    const sub = await db.librarySubmission.findUnique({ where: { id: d.id } });
    if (!sub) return NextResponse.json({ error: t("Submission not found") }, { status: 404 });
    if (sub.status !== "pending") return NextResponse.json({ error: t("This submission is already {status}.", { status: sub.status }) }, { status: 409 });
    if (d.decision === "reject") {
      await db.librarySubmission.update({ where: { id: sub.id }, data: { status: "rejected", decidedByName: by, decidedAt: new Date(), decisionNote: d.note?.trim() || null } });
      return NextResponse.json({ ok: true, status: "rejected" });
    }
    let p: SubmissionPayload;
    try { p = JSON.parse(sub.payloadJson); } catch { return NextResponse.json({ error: t("The submission is unreadable.") }, { status: 400 }); }
    // Accept: a new DRAFT item (reviewed and published like any other); an existing name is linked instead.
    const existing = await db.libraryItem.findFirst({ where: { kind: sub.kind, name: { equals: sub.name, mode: "insensitive" } } });
    const item = existing ?? await db.libraryItem.create({
      data: {
        ...itemData(sub.kind as LibraryKind, { name: sub.name, definition: p.definition ?? undefined, category: p.category ?? undefined, domain: p.domain ?? undefined, statements: p.statements, suggestedLevel: p.suggestedLevel, suggestedCrit: p.suggestedCrit, industries: p.industries, source: "Contributed by an Edstellar client" })!,
        status: "draft", createdByName: by,
      },
    });
    await db.librarySubmission.update({ where: { id: sub.id }, data: { status: "accepted", libraryItemId: item.id, decidedByName: by, decidedAt: new Date(), decisionNote: d.note?.trim() || (existing ? `Linked to the existing library item "${existing.name}"` : null) } });
    return NextResponse.json({ ok: true, status: "accepted", itemId: item.id, linked: !!existing });
  });
}
