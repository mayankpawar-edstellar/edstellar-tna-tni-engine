// Multi-tenant Prisma router.
//
// Every onboarded organisation lives in its OWN Postgres schema holding the full model set, so
// the application code keeps its single-organisation assumptions (getActiveOrg() = "the" org)
// and organisations can never see each other's rows. The platform registry (Tenant,
// PlatformUser, UserDirectory) lives in the "platform" schema.
//
// `prisma` below is a drop-in proxy for a PrismaClient: each call resolves the CURRENT tenant and
// forwards to that schema's client. The tenant comes from, in order:
//   1. an explicit `withTenant(id, fn)` scope (login, onboarding, background jobs, platform tools);
//   2. the tenant already resolved for this HTTP request (cached on Next's request store);
//   3. the signed session cookie (session.tenantId).
// With none of these the call throws NoTenantError — there is no "default" organisation.
import { PrismaClient } from "@prisma/client";
import { AsyncLocalStorage } from "node:async_hooks";
import { getIronSession } from "iron-session";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { sessionOptions, type AppSession } from "@/lib/auth/session-config";
import { tx } from "@/lib/i18n/config";

export const PLATFORM_SCHEMA = "platform";

export class NoTenantError extends Error {
  status = 401;
  constructor(message: string = tx("No organisation is selected for this request.")) {
    super(message);
    this.name = "NoTenantError";
  }
}

export interface TenantCtx {
  tenantId: string;
  schema: string;
}

interface TenantRow { schema: string; status: string; name: string; plan: string; at: number }

const g = globalThis as unknown as {
  __tnaClients?: Map<string, PrismaClient>;
  __tnaTenants?: Map<string, TenantRow>;
  __tnaReqTenant?: WeakMap<object, TenantCtx>;
  __tnaTenantStore?: AsyncLocalStorage<TenantCtx>;
  __tenantKeySync?: () => string | undefined;
};
const clients = (g.__tnaClients ??= new Map());
const tenantCache = (g.__tnaTenants ??= new Map());
const reqTenant = (g.__tnaReqTenant ??= new WeakMap());
export const tenantStore = (g.__tnaTenantStore ??= new AsyncLocalStorage<TenantCtx>());

const TENANT_TTL_MS = 15_000;

/** Connection string for one Postgres schema (organisation or platform). */
export function databaseUrlFor(schema: string, poolSize?: number): string {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set");
  const u = new URL(base);
  u.searchParams.set("schema", schema);
  // Neon's pooled endpoint is PgBouncer in transaction mode: tell Prisma (no cached prepared
  // statements). Safe here because Prisma schema-qualifies every table and there is no raw SQL.
  if (u.hostname.includes("-pooler") && !u.searchParams.has("pgbouncer")) u.searchParams.set("pgbouncer", "true");
  if (poolSize !== undefined) u.searchParams.set("connection_limit", String(poolSize));
  else if (!u.searchParams.has("connection_limit")) u.searchParams.set("connection_limit", process.env.TENANT_POOL_SIZE || "5");
  return u.toString();
}

/** The (cached) client bound to one schema. */
export function clientForSchema(schema: string): PrismaClient {
  let c = clients.get(schema);
  if (!c) {
    c = new PrismaClient({
      datasourceUrl: databaseUrlFor(schema),
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
    clients.set(schema, c);
  }
  return c;
}

/** Client for the platform registry (Tenant / PlatformUser / UserDirectory). */
export function platformDb(): PrismaClient {
  return clientForSchema(PLATFORM_SCHEMA);
}

/** Registry row for a tenant (short-lived cache). */
export async function tenantInfo(tenantId: string): Promise<TenantRow | null> {
  const hit = tenantCache.get(tenantId);
  if (hit && Date.now() - hit.at < TENANT_TTL_MS) return hit;
  const t = await platformDb().tenant.findUnique({ where: { id: tenantId }, select: { schemaName: true, status: true, name: true, plan: true } });
  if (!t) { tenantCache.delete(tenantId); return null; }
  const row = { schema: t.schemaName, status: t.status, name: t.name, plan: t.plan, at: Date.now() };
  tenantCache.set(tenantId, row);
  return row;
}

/** Drop a tenant from the cache after its status changes. */
export function invalidateTenant(tenantId: string) {
  tenantCache.delete(tenantId);
}

/** Run `fn` against one organisation's schema (any status — callers decide what is allowed). */
export async function withTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  const t = await tenantInfo(tenantId);
  if (!t) throw new NoTenantError(tx("Unknown organisation."));
  return tenantStore.run({ tenantId, schema: t.schema }, fn);
}

function requestKey(): object | undefined {
  try {
    return (workUnitAsyncStorage.getStore() as object | undefined) ?? undefined;
  } catch {
    return undefined;
  }
}

/** The tenant already known for this execution (explicit scope or this request), without I/O. */
export function currentTenantSync(): TenantCtx | undefined {
  const s = tenantStore.getStore();
  if (s) return s;
  const k = requestKey();
  return k ? reqTenant.get(k) : undefined;
}

/** Resolve the current tenant (see header). Throws NoTenantError when there is none. */
export async function currentTenant(): Promise<TenantCtx> {
  const known = currentTenantSync();
  if (known) return known;
  let tenantId: string | undefined;
  try {
    const { cookies } = await import("next/headers");
    const session = await getIronSession<AppSession>(await cookies(), sessionOptions);
    tenantId = session.tenantId;
  } catch {
    // Outside an HTTP request (scripts): fall through to TENANT_SCHEMA.
  }
  if (!tenantId) {
    const env = process.env.TENANT_SCHEMA;
    if (env) return { tenantId: `schema:${env}`, schema: env };
    throw new NoTenantError();
  }
  const t = await tenantInfo(tenantId);
  if (!t || t.status !== "active") throw new NoTenantError(tx("This organisation is not active."));
  const ctx = { tenantId, schema: t.schema };
  const k = requestKey();
  if (k) reqTenant.set(k, ctx);
  return ctx;
}

/** Start a background task that keeps the caller's tenant after the request has finished. */
export async function inCurrentTenant<T>(fn: () => Promise<T>): Promise<() => Promise<T>> {
  const ctx = await currentTenant();
  return () => tenantStore.run(ctx, fn);
}

// Synchronous tenant key for the permission-override cache in lib/auth/rbac.ts (client-safe
// module, so it reads this hook instead of importing the router).
g.__tenantKeySync = () => currentTenantSync()?.tenantId;

// ---------------------------------------------------------------------------- the proxy
type AnyFn = (...args: unknown[]) => unknown;
type Delegates = Record<string, Record<string, AnyFn>>;
const modelProxies = new Map<string, unknown>();

/**
 * A model call routed to the current tenant. Like Prisma's own PrismaPromise it is LAZY: the query
 * runs when awaited / then'd. `$transaction([...])` reads `model / op / args` back and rebuilds each
 * call on the tenant's real client so the whole batch runs in one database transaction.
 */
class TenantCall<T = unknown> implements PromiseLike<T> {
  private p?: Promise<T>;
  constructor(readonly model: string, readonly op: string, readonly args: unknown[]) {}
  bind(client: PrismaClient): unknown {
    return (client as unknown as Delegates)[this.model][this.op](...this.args);
  }
  private run(): Promise<T> {
    return (this.p ??= currentTenant().then((t) => this.bind(clientForSchema(t.schema)) as Promise<T>));
  }
  then<A = T, B = never>(ok?: ((v: T) => A | PromiseLike<A>) | null, err?: ((e: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return this.run().then(ok, err);
  }
  catch<B = never>(err?: ((e: unknown) => B | PromiseLike<B>) | null): Promise<T | B> {
    return this.run().catch(err);
  }
  finally(f?: (() => void) | null): Promise<T> {
    return this.run().finally(f);
  }
  get [Symbol.toStringTag]() {
    return "PrismaPromise";
  }
}

function modelDelegate(model: string) {
  return new Proxy(
    {},
    {
      get(_t, op) {
        if (typeof op !== "string" || op === "then") return undefined;
        return (...args: unknown[]) => new TenantCall(model, op, args);
      },
    }
  );
}

/** `$transaction` on the tenant client: batch form rebuilds each TenantCall; callback form passes through. */
async function tenantTransaction(arg: unknown, opts?: unknown): Promise<unknown> {
  const client = clientForSchema((await currentTenant()).schema);
  if (Array.isArray(arg)) {
    const calls = arg.map((c) => {
      if (c instanceof TenantCall) return c.bind(client);
      throw new Error("prisma.$transaction([...]) only accepts un-awaited prisma calls.");
    });
    return (client.$transaction as unknown as (a: unknown[], o?: unknown) => Promise<unknown>)(calls, opts);
  }
  return (client.$transaction as unknown as (f: unknown, o?: unknown) => Promise<unknown>)(arg, opts);
}

/** Tenant-routed client — use exactly like a PrismaClient. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    if (typeof prop !== "string" || prop === "then") return undefined;
    if (prop === "$transaction") return tenantTransaction;
    if (prop.startsWith("$")) {
      return (...args: unknown[]) =>
        currentTenant().then((t) => (clientForSchema(t.schema) as unknown as Record<string, AnyFn>)[prop](...args));
    }
    let d = modelProxies.get(prop);
    if (!d) { d = modelDelegate(prop); modelProxies.set(prop, d); }
    return d;
  },
});
