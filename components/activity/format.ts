// Compact rendering of an Activity Log entry's before/after (BRD v2.1 §10.3 "from → to").
// Pure; shared by the Activity Log screen and its CSV export so both read the same.

const MAX = 80;

function parse(json: string | null | undefined): unknown {
  if (json == null) return undefined;
  try { return JSON.parse(json); } catch { return json; }
}

function show(v: unknown): string {
  if (v === undefined) return "—";
  if (v === null || v === "") return "none";
  if (typeof v === "boolean") return v ? "on" : "off";
  if (typeof v === "number" || typeof v === "string") return String(v);
  const s = JSON.stringify(v);
  return s.length > MAX ? s.slice(0, MAX - 1) + "…" : s;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** "status: draft → locked; version: v1 → v2" — only keys that changed; "" when nothing to show. */
export function formatChange(beforeJson: string | null | undefined, afterJson: string | null | undefined): string {
  const b = parse(beforeJson), a = parse(afterJson);
  if (b === undefined && a === undefined) return "";
  if (isObj(b) || isObj(a)) {
    const bo = isObj(b) ? b : {}, ao = isObj(a) ? a : {};
    const keys = [...new Set([...Object.keys(bo), ...Object.keys(ao)])];
    const parts = keys
      .filter((k) => JSON.stringify(bo[k]) !== JSON.stringify(ao[k]))
      .map((k) => (b === undefined || b === null ? `${k}: ${show(ao[k])}` : a === undefined ? `${k}: ${show(bo[k])} → —` : `${k}: ${show(bo[k])} → ${show(ao[k])}`));
    // Nothing changed per key (e.g. a re-save) — still name the record state.
    return parts.length ? parts.join("; ") : keys.map((k) => `${k}: ${show(ao[k] ?? bo[k])}`).join("; ");
  }
  if (b === undefined || b === null) return `→ ${show(a)}`;
  return `${show(b)} → ${show(a)}`;
}

/** Readable record label from the entity type ("FrameworkVersion" → "Framework version"). */
export function formatRecord(entityType: string | null | undefined): string {
  if (!entityType) return "";
  const s = entityType.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
