// Edstellar library — server-side reads and the tenant-side copy operations.
// The library itself is read from the platform schema (platformDb); copies are written to the
// current organisation's schema through the tenant-routed `prisma`.
import "server-only";
import { prisma, platformDb } from "@/lib/db/prisma";
import { canonKey, editDistance, UNCATEGORISED, PLACEHOLDER_DEFINITION, placeholderStatement, type CfTables } from "@/lib/framework/tables";
import { toView, type LibraryItemView, type LibraryKind } from "@/lib/library/types";
import { tx } from "@/lib/i18n/config";

export async function publishedItems(kind?: LibraryKind): Promise<LibraryItemView[]> {
  const rows = await platformDb().libraryItem.findMany({ where: { status: "published", ...(kind ? { kind } : {}) }, orderBy: [{ kind: "asc" }, { name: "asc" }] });
  return rows.map(toView);
}

export async function publishedByIds(ids: string[]): Promise<LibraryItemView[]> {
  if (!ids.length) return [];
  const rows = await platformDb().libraryItem.findMany({ where: { id: { in: ids }, status: "published" } });
  return rows.map(toView);
}

/** The organisation's current items, keyed for matching library items against them. */
export async function frameworkIndex(organisationId: string) {
  const [skills, comps] = await Promise.all([
    prisma.skill.findMany({ where: { organisationId }, select: { id: true, name: true, retired: true, libraryItemId: true, libraryVersion: true, domain: { select: { name: true } } } }),
    prisma.competency.findMany({ where: { organisationId }, select: { id: true, name: true, retired: true, libraryItemId: true, libraryVersion: true } }),
  ]);
  return { skills, comps };
}

export type MatchState = { state: "in" | "similar" | "retired"; name: string } | null;

/** Is this library item already in the framework (exact name), retired there, or a probable alias? */
export function matchItem(item: Pick<LibraryItemView, "kind" | "name" | "id">, idx: Awaited<ReturnType<typeof frameworkIndex>>): MatchState {
  const list = item.kind === "skill" ? idx.skills : idx.comps;
  const key = canonKey(item.name);
  const exact = list.find((x) => x.libraryItemId === item.id || canonKey(x.name) === key);
  if (exact) return { state: exact.retired ? "retired" : "in", name: exact.name };
  if (key.length >= 5) {
    // Allowed edits scale with length, so "GMP Compliance" is not taken for "GST Compliance".
    const allowed = Math.max(1, Math.floor(key.length / 8));
    const near = list.find((x) => !x.retired && editDistance(canonKey(x.name), key) <= allowed);
    if (near) return { state: "similar", name: near.name };
  }
  return null;
}

const provenance = (item: LibraryItemView, by: string) =>
  JSON.stringify({ source: `Edstellar library${item.source && item.source !== "Edstellar original" ? ` (${item.source})` : ""} · v${item.version}`, sourceJds: [], confirmedBy: by });

/** Copy a published library competency into the Draft framework (reinstating a retired one). */
export async function copyCompetency(organisationId: string, item: LibraryItemView, version: string) {
  const existing = await prisma.competency.findFirst({ where: { organisationId, name: { equals: item.name, mode: "insensitive" } } });
  if (existing && !existing.retired) return { ok: false as const, reason: tx("Already in the framework") };
  const def = (item.definition || "").trim();
  const data = {
    definition: def || PLACEHOLDER_DEFINITION, definitionMissing: !def, category: item.category,
    criticality: item.suggestedCrit, requiredLevel: item.suggestedLevel, manuallyAdded: true, isModified: true, addedInVersion: version,
    retired: false, retiredReason: null, retiredByName: null, retiredAt: null,
    libraryItemId: item.id, libraryVersion: item.version,
  };
  const comp = existing
    ? await prisma.competency.update({ where: { id: existing.id }, data })
    : await prisma.competency.create({ data: { organisationId, name: item.name, ...data } });
  await prisma.competencyStatement.deleteMany({ where: { competencyId: comp.id } });
  await prisma.competencyStatement.createMany({
    data: [0, 1, 2].map((i) => ({ competencyId: comp.id, order: i, text: item.statements[i] || placeholderStatement(i + 1), placeholder: !item.statements[i] })),
  });
  return { ok: true as const, id: comp.id, reinstated: !!existing };
}

/** Copy a published library skill into the Draft framework, filing it under its library domain. */
export async function copySkill(organisationId: string, item: LibraryItemView, version: string, by: string) {
  const existing = await prisma.skill.findFirst({ where: { organisationId, name: { equals: item.name, mode: "insensitive" } } });
  if (existing && !existing.retired) return { ok: false as const, reason: tx("Already in the framework") };
  const domName = (item.domain || "").trim() || UNCATEGORISED;
  let dom = await prisma.domain.findFirst({ where: { organisationId, name: { equals: domName, mode: "insensitive" } } });
  if (!dom) {
    const rank = await prisma.domain.count({ where: { organisationId } });
    dom = await prisma.domain.create({ data: { organisationId, name: domName, knowledgeArea: domName, criticality: "C2", rank: domName === UNCATEGORISED ? 999 : rank } });
  }
  const data = {
    domainId: dom.id, criticality: item.suggestedCrit, typicalRequired: item.suggestedLevel, manuallyAdded: true, confirmed: true, isModified: true, addedInVersion: version,
    retired: false, retiredReason: null, retiredByName: null, retiredAt: null, provenanceJson: provenance(item, by),
    libraryItemId: item.id, libraryVersion: item.version,
  };
  const skill = existing
    ? await prisma.skill.update({ where: { id: existing.id }, data })
    : await prisma.skill.create({ data: { organisationId, name: item.name, ...data } });
  return { ok: true as const, id: skill.id, reinstated: !!existing, domain: dom.name };
}

/** Library items as competency-framework tables (the "Use library pack" source). */
export function libraryCfTables(items: LibraryItemView[]): CfTables {
  return {
    taxonomy: items.filter((i) => i.kind === "skill").map((i) => ({ domain: i.domain || UNCATEGORISED, skill: i.name, domainDefinition: "", criticality: i.suggestedCrit })),
    dictionary: items.filter((i) => i.kind === "competency").map((i) => ({
      competency: i.name, definition: i.definition || "", category: i.category || "", statements: i.statements.slice(0, 3), criticality: i.suggestedCrit,
      status: i.definition ? "valid" as const : "missing definition" as const,
    })),
  };
}

/** Union two framework tables; rows already in `base` (same canonical name) win. */
export function mergeCfTables(base: CfTables | null, extra: CfTables): CfTables {
  const tax = [...(base?.taxonomy || [])], dict = [...(base?.dictionary || [])];
  const taxKeys = new Set(tax.map((t) => canonKey(t.skill))), dictKeys = new Set(dict.map((d) => canonKey(d.competency)));
  extra.taxonomy.forEach((t) => { if (!taxKeys.has(canonKey(t.skill))) { tax.push(t); taxKeys.add(canonKey(t.skill)); } });
  extra.dictionary.forEach((d) => { if (!dictKeys.has(canonKey(d.competency))) { dict.push(d); dictKeys.add(canonKey(d.competency)); } });
  return { taxonomy: tax, dictionary: dict };
}
