// HRIS connectors (BRD §6.1 "HRIS sync"). Each provider pulls the active workforce and returns
// flat records (nested JSON → dot-path keys) so the importer's column-mapping step treats an HRIS
// pull exactly like a spreadsheet: HRIS field → engine field → sanitise dry-run → apply.
import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { HrisProvider } from "./providers";
import { translate, tx, type TVars } from "@/lib/i18n/config";

export type FlatRecord = Record<string, string>;
export interface PullResult { headers: string[]; records: FlatRecord[] }

export class HrisError extends Error {
  status = 502;
  /** English key + values so API responses can show the message in the user's language. */
  i18n: { key: string; vars?: TVars };
  constructor(message: string, status = 502, vars?: TVars) {
    super(vars ? translate({}, message, vars) : message); this.name = "HrisError"; this.status = status; this.i18n = { key: message, vars };
  }
}

const MAX_RECORDS = 100_000;
const MAX_PAGES = 500;
const TIMEOUT_MS = 30_000;

// --------------------------------------------------------------------------- outbound safety
// The URL is admin-supplied and fetched from our server, so guard against SSRF: HTTPS only and no
// private/loopback targets in production. On-prem HRIS on a private network can opt in via env.
function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

async function assertSafeUrl(raw: string): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new HrisError(tx("Not a valid URL: {raw}"), 400, { raw }); }
  const prod = process.env.NODE_ENV === "production";
  const allowHttp = !prod || process.env.HRIS_ALLOW_INSECURE === "1";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && allowHttp)) throw new HrisError(tx("HRIS endpoints must use HTTPS."), 400);
  if (prod && process.env.HRIS_ALLOW_PRIVATE !== "1") {
    const host = u.hostname.replace(/^\[|\]$/g, ""); // IPv6 literals arrive bracketed
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
    if (addrs.length === 0) throw new HrisError(tx("Could not resolve {host}."), 400, { host });
    if (addrs.some((a) => privateAddress(a.address))) throw new HrisError(tx("HRIS endpoint resolves to a private network address, which is blocked."), 400);
  }
  return u;
}

async function getJson(url: string, init: RequestInit & { origin?: string } = {}): Promise<unknown> {
  const u = await assertSafeUrl(url);
  // Pagination links must stay on the configured host so credentials never leak elsewhere.
  if (init.origin && u.origin !== init.origin) throw new HrisError(tx("Next-page link points to a different host; refusing to follow it."));
  let res: Response;
  try {
    res = await fetch(u, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json", ...(init.headers || {}) } });
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "TimeoutError" ? "timed out after 30s" : e.message) : "network error";
    throw new HrisError(tx("Couldn't reach {host}: {msg}"), 502, { host: u.host, msg });
  }
  if (res.status === 401 || res.status === 403) throw new HrisError(tx("{host} rejected the credentials (HTTP {status})."), 400, { host: u.host, status: res.status });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 200).replace(/\s+/g, " ");
    throw new HrisError(body ? tx("{host} returned HTTP {status} — {body}") : tx("{host} returned HTTP {status}"), 502, { host: u.host, status: res.status, body });
  }
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new HrisError(tx("{host} did not return JSON (check the URL / format=json)."), 502, { host: u.host }); }
}

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

// --------------------------------------------------------------------------- flattening
function flatten(obj: unknown, prefix = "", out: FlatRecord = {}): FlatRecord {
  if (obj === null || obj === undefined) return out;
  if (Array.isArray(obj)) {
    if (obj.every((v) => v === null || typeof v !== "object")) { if (prefix) out[prefix] = obj.filter((v) => v != null).join("; "); }
    else if (obj.length) flatten(obj[0], prefix, out); // multi-valued references: take the primary
    return out;
  }
  if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (k === "__metadata" || k === "__deferred") continue; // OData plumbing
      flatten(v, prefix ? `${prefix}.${k}` : k, out);
    }
    return out;
  }
  if (prefix) out[prefix] = String(obj);
  return out;
}

const pick = (obj: unknown, path: string): unknown =>
  path.split(".").filter(Boolean).reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);

// A partial pull is dangerous (leavers are inferred from absence), so limits fail the sync outright.
function assertComplete(count: number, nextPending: boolean) {
  if (count > MAX_RECORDS) throw new HrisError(tx("The HRIS returned more than {max} records — the sync limit. Nothing was imported; narrow the report or contact support."), 502, { max: MAX_RECORDS.toLocaleString() });
  if (nextPending) throw new HrisError(tx("Stopped after {pages} pages with more still to come. Nothing was imported, because a partial pull would make the missing employees look like leavers."), 502, { pages: MAX_PAGES });
}

function toResult(raw: unknown[]): PullResult {
  assertComplete(raw.length, false);
  const records = raw.map((r) => {
    const f = flatten(r);
    // Many HRIS split the name — synthesise one so "Full name" can be mapped directly.
    const keys = Object.keys(f);
    const first = f[keys.find((k) => /(^|[._])(legal_)?first(_?name)?$/i.test(k)) ?? ""];
    const last = f[keys.find((k) => /(^|[._])(legal_)?last(_?name)?$/i.test(k)) ?? ""];
    if ((first || last) && !f._fullName) f._fullName = [first, last].filter(Boolean).join(" ").trim();
    return f;
  });
  const headers: string[] = [];
  const seen = new Set<string>();
  for (const r of records) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); headers.push(k); }
  return { headers, records };
}

// --------------------------------------------------------------------------- providers
async function pullWorkday(c: Record<string, string>, s: Record<string, string>): Promise<unknown[]> {
  if (!c.reportUrl || !c.username || !s.password) throw new HrisError(tx("Report URL, integration user and password are required."), 400);
  const u = new URL(c.reportUrl);
  if (!u.searchParams.has("format")) u.searchParams.set("format", "json");
  const data = await getJson(u.toString(), { headers: { Authorization: basic(c.username, s.password) } });
  const rows = pick(data, "Report_Entry");
  if (!Array.isArray(rows)) throw new HrisError(tx("Workday response has no Report_Entry list — is this a RaaS report URL with format=json?"));
  return rows;
}

const SF_SELECT = ["userId", "empId", "username", "firstName", "lastName", "email", "department", "division", "title", "jobCode", "payGrade", "location", "status", "manager/userId"];
async function pullSuccessFactors(c: Record<string, string>, s: Record<string, string>): Promise<unknown[]> {
  if (!c.apiServer || !c.companyId || !c.username || !s.password) throw new HrisError(tx("API server, company ID, user and password are required."), 400);
  // Accept the bare API host or a pasted ".../odata/v2" URL.
  const root = c.apiServer.trim().replace(/\/+$/, "").replace(/\/odata\/v2$/i, "");
  const base = new URL(root);
  const q = new URLSearchParams({ $format: "json", $filter: "status eq 't'", $select: SF_SELECT.join(","), $expand: "manager", $top: "1000" });
  let next: string | undefined = `${root}/odata/v2/User?${q.toString()}`;
  const auth = { Authorization: basic(`${c.username}@${c.companyId}`, s.password) };
  const all: unknown[] = [];
  for (let page = 0; next && page < MAX_PAGES && all.length <= MAX_RECORDS; page++) {
    const data = await getJson(next, { headers: auth, origin: base.origin });
    const rows = pick(data, "d.results");
    if (!Array.isArray(rows)) throw new HrisError(tx("SuccessFactors response has no d.results list."));
    all.push(...rows);
    const n = pick(data, "d.__next");
    next = typeof n === "string" ? n : undefined;
  }
  assertComplete(all.length, !!next);
  return all;
}

const BAMBOO_FIELDS = ["employeeNumber", "displayName", "firstName", "lastName", "workEmail", "department", "division", "jobTitle", "location", "supervisorEId", "supervisorEmail", "employmentHistoryStatus", "status"];
async function pullBamboo(c: Record<string, string>, s: Record<string, string>): Promise<unknown[]> {
  const sub = (c.subdomain || "").trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(sub) || !s.apiKey) throw new HrisError(tx("A valid company subdomain and API key are required."), 400);
  const extra = (c.extraFields || "").split(",").map((x) => x.trim()).filter((x) => /^[A-Za-z0-9_.-]+$/.test(x));
  const data = await getJson(`https://api.bamboohr.com/api/gateway.php/${sub}/v1/reports/custom?format=JSON&onlyCurrent=true`, {
    method: "POST",
    headers: { Authorization: basic(s.apiKey, "x"), "Content-Type": "application/json" },
    body: JSON.stringify({ title: "TNA employee master", fields: [...BAMBOO_FIELDS, ...extra] }),
  });
  const rows = pick(data, "employees");
  if (!Array.isArray(rows)) throw new HrisError(tx("BambooHR response has no employees list."));
  return rows.filter((r) => String((r as Record<string, unknown>).status ?? "Active").toLowerCase() !== "inactive");
}

async function pullRest(c: Record<string, string>, s: Record<string, string>): Promise<unknown[]> {
  if (!c.url) throw new HrisError(tx("Endpoint URL is required."), 400);
  const origin = new URL(c.url).origin;
  const headers: Record<string, string> = {};
  if (c.authType === "bearer" && s.token) headers.Authorization = `Bearer ${s.token}`;
  if (c.authType === "basic") headers.Authorization = basic(c.username || "", s.token || "");
  if (c.authType === "header" && c.username) headers[c.username] = s.token || "";
  const all: unknown[] = [];
  const seen = new Set<string>();
  let next: string | undefined = c.url;
  for (let page = 0; next && page < MAX_PAGES && all.length <= MAX_RECORDS; page++) {
    seen.add(next);
    const data = await getJson(next, { headers, origin });
    let rows: unknown = c.dataPath ? pick(data, c.dataPath) : data;
    if (!Array.isArray(rows) && rows && typeof rows === "object") rows = Object.values(rows).find(Array.isArray);
    if (!Array.isArray(rows)) throw (c.dataPath ? new HrisError(tx("Nothing found at \"{path}\" in the response."), 502, { path: c.dataPath }) : new HrisError(tx("Response isn't a list — set the records path.")));
    // Without a next-page path we only ever see page 1 — refuse if the API says there is more.
    if (page === 0 && !c.nextPath) {
      const total = reportedTotal(data);
      if (total !== null && total > rows.length) throw new HrisError(tx("The API reports {total} records but returned {returned} — it is paginated. Set the next-page path (or a page-size parameter in the URL) so the whole workforce is pulled."), 400, { total: total.toLocaleString(), returned: rows.length.toLocaleString() });
    }
    all.push(...rows);
    const n = c.nextPath ? pick(data, c.nextPath) : undefined;
    next = typeof n === "string" && n ? new URL(n, next).toString() : undefined;
    if (next && seen.has(next)) throw new HrisError(tx("The next-page link repeats a page already fetched — check the next-page path."));
  }
  assertComplete(all.length, !!next);
  return activeOnly(all, c.statusField, c.activeValues);
}

// Common "total" counters in paginated JSON APIs, at the top level or one level down (meta / pagination).
const TOTAL_KEYS = ["total", "totalCount", "total_count", "totalRecords", "totalResults", "total_results", "totalItems", "count", "@odata.count", "__count"];
function reportedTotal(data: unknown): number | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const scopes = [data as Record<string, unknown>, ...Object.values(data as Record<string, unknown>).filter((v): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v))];
  for (const o of scopes) for (const k of TOTAL_KEYS) {
    const v = Number(o[k]);
    if (o[k] !== undefined && o[k] !== null && o[k] !== "" && Number.isFinite(v)) return v;
  }
  return null;
}

// Optional "status field = active value(s)" filter for feeds that also list leavers.
function activeOnly(rows: unknown[], field?: string, values?: string): unknown[] {
  const f = (field || "").trim();
  if (!f) return rows;
  const ok = (values || "active").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  const vals = rows.map((r) => pick(r, f));
  if (rows.length && vals.every((v) => v === undefined || v === null)) throw new HrisError(tx("No record has a \"{field}\" field — check the status field name."), 400, { field: f });
  return rows.filter((_, i) => ok.includes(String(vals[i] ?? "").trim().toLowerCase()));
}

export async function pullEmployees(provider: HrisProvider, config: Record<string, string>, secrets: Record<string, string>): Promise<PullResult> {
  const fn = { workday: pullWorkday, successfactors: pullSuccessFactors, bamboohr: pullBamboo, rest: pullRest }[provider];
  if (!fn) throw new HrisError(tx("Unknown provider: {provider}"), 400, { provider });
  return toResult(await fn(config, secrets));
}
