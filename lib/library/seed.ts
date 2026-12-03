// Seed the Edstellar library from prisma/data/library/*.json into the platform schema.
// Plain Node (no Next / server-only imports) so prisma/migrate-all.ts can run it at startup.
// Idempotent and additive: only items whose (kind, name) is not in the library yet are inserted,
// always as DRAFT — Edstellar L&D reviews and publishes them in the portal. Staff edits, retired
// items and published items are never touched.
import { promises as fs } from "fs";
import path from "path";
import type { PrismaClient } from "@prisma/client";
import { clampLevel, cleanCrit, type LibraryKind, type LibrarySeedItem } from "./types";

export interface SeedFile { competencies?: LibrarySeedItem[]; skills?: LibrarySeedItem[] }

/** Normalise one seed/import item into LibraryItem create data (null when unusable). */
export function itemData(kind: LibraryKind, it: LibrarySeedItem) {
  const name = String(it.name ?? "").trim();
  if (!name) return null;
  const industries = (it.industries || []).map((x) => String(x).trim()).filter(Boolean);
  const statements = (it.statements || []).map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 3);
  return {
    kind, name,
    definition: String(it.definition ?? "").trim() || null,
    category: kind === "competency" ? String(it.category ?? "").trim() || null : null,
    domain: kind === "skill" ? String(it.domain ?? "").trim() || null : null,
    scope: industries.length || it.scope === "industry" ? "industry" : "general",
    industriesJson: JSON.stringify(industries),
    roleTypesJson: JSON.stringify((it.roleTypes || []).map((x) => String(x).trim()).filter(Boolean)),
    suggestedLevel: clampLevel(it.suggestedLevel),
    suggestedCrit: cleanCrit(it.suggestedCrit),
    statementsJson: kind === "competency" ? JSON.stringify(statements) : null,
    source: String(it.source ?? "").trim() || "Edstellar original",
  };
}

export async function seedLibrary(db: PrismaClient, dir = path.join(process.cwd(), "prisma", "data", "library")): Promise<{ added: number; skipped: number }> {
  let files: string[] = [];
  try { files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).sort(); } catch { return { added: 0, skipped: 0 }; }
  const existing = new Set((await db.libraryItem.findMany({ select: { kind: true, name: true } })).map((r) => `${r.kind}|${r.name.toLowerCase()}`));
  // Collect every file first: the same item named in two packs is merged (industries unioned).
  type Row = NonNullable<ReturnType<typeof itemData>>;
  const byKey = new Map<string, Row>();
  for (const f of files) {
    let data: SeedFile;
    try { data = JSON.parse(await fs.readFile(path.join(dir, f), "utf8")); } catch (e) { console.error(`[library] could not read ${f}:`, e); continue; }
    const rows = [
      ...(data.competencies || []).map((it) => itemData("competency", it)),
      ...(data.skills || []).map((it) => itemData("skill", it)),
    ].filter((x): x is Row => !!x);
    for (const r of rows) {
      const k = `${r.kind}|${r.name.toLowerCase()}`;
      const prior = byKey.get(k);
      if (!prior) { byKey.set(k, r); continue; }
      // General in either pack wins (it applies everywhere); otherwise the industries are unioned.
      if (prior.scope === "general" || r.scope === "general") { prior.scope = "general"; prior.industriesJson = "[]"; continue; }
      prior.industriesJson = JSON.stringify([...new Set([...JSON.parse(prior.industriesJson), ...JSON.parse(r.industriesJson)])]);
    }
  }
  let added = 0, skipped = 0;
  for (const [k, r] of byKey) {
    if (existing.has(k)) { skipped++; continue; }
    await db.libraryItem.create({ data: { ...r, status: "draft", createdByName: "Edstellar seed" } });
    existing.add(k);
    added++;
  }
  return { added, skipped };
}
