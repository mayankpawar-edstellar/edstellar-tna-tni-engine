// Edstellar competency & skills library — shared types and pure helpers (client-safe).
// The library lives in the platform schema (LibraryItem); tenants copy published items into their
// own framework as snapshots, and may offer their own items back (LibrarySubmission).

export type LibraryKind = "competency" | "skill";
export type LibraryScope = "general" | "industry";
export type LibraryStatus = "draft" | "published" | "retired";

export const LIBRARY_CATEGORIES = ["Core", "Behavioural", "Leadership", "Technical"] as const;
export const LIBRARY_ROLE_TYPES = ["Frontline", "Specialist", "Supervisor", "Leader"] as const;

export interface LibraryItemView {
  id: string;
  kind: LibraryKind;
  name: string;
  definition: string | null;
  category: string | null;
  domain: string | null;
  scope: LibraryScope;
  industries: string[];
  roleTypes: string[];
  suggestedLevel: number;
  suggestedCrit: string;
  statements: string[];
  source: string | null;
  status: LibraryStatus;
  version: number;
  updatedAt: string;
}

/** One item as it appears in a seed / import file (prisma/data/library/*.json). */
export interface LibrarySeedItem {
  name: string;
  definition?: string;
  category?: string;
  domain?: string;
  scope?: string;
  industries?: string[];
  roleTypes?: string[];
  suggestedLevel?: number;
  suggestedCrit?: string;
  statements?: string[];
  source?: string;
}

export interface SubmissionPayload {
  definition: string | null;
  category: string | null;
  domain: string | null;
  statements: string[];
  suggestedLevel: number;
  suggestedCrit: string;
  industries: string[];
}

export const parseList = (json: string | null | undefined): string[] => {
  try {
    const v = json ? JSON.parse(json) : [];
    return Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : [];
  } catch { return []; }
};

export const clampLevel = (n: unknown, d = 3) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v >= 1 && v <= 4 ? v : d;
};
export const cleanCrit = (c: unknown, d = "C2") => (/^C[1-4]$/i.test(String(c ?? "").trim()) ? String(c).trim().toUpperCase() : d);

/** Row → view (accepts the Prisma row shape). */
export function toView(r: {
  id: string; kind: string; name: string; definition: string | null; category: string | null; domain: string | null; scope: string;
  industriesJson: string | null; roleTypesJson: string | null; suggestedLevel: number; suggestedCrit: string; statementsJson: string | null;
  source: string | null; status: string; version: number; updatedAt: Date;
}): LibraryItemView {
  return {
    id: r.id, kind: r.kind === "skill" ? "skill" : "competency", name: r.name, definition: r.definition, category: r.category, domain: r.domain,
    scope: r.scope === "industry" ? "industry" : "general", industries: parseList(r.industriesJson), roleTypes: parseList(r.roleTypesJson),
    suggestedLevel: r.suggestedLevel, suggestedCrit: r.suggestedCrit, statements: parseList(r.statementsJson), source: r.source,
    status: (["draft", "published", "retired"].includes(r.status) ? r.status : "draft") as LibraryStatus, version: r.version, updatedAt: r.updatedAt.toISOString(),
  };
}

/** Does a library item apply to an organisation in `industry`? General items always do. */
export const appliesTo = (item: Pick<LibraryItemView, "scope" | "industries">, industry: string | null | undefined) =>
  item.scope === "general" || (!!industry && item.industries.some((i) => i.toLowerCase() === industry.toLowerCase()));
