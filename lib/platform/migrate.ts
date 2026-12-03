// Apply the Prisma migrations to one Postgres schema (an organisation or the platform registry).
// Shared by the runtime onboarding flow and prisma/migrate-all.ts. Plain Node — no Next imports.
import { spawn } from "child_process";
import path from "path";

export const SCHEMA_RE = /^[a-z][a-z0-9_]{2,62}$/;

/**
 * Direct (unpooled) URL for one schema — migrations and maintenance clients. `prisma migrate`
 * fails through a transaction-mode pooler, so prefer DATABASE_URL_UNPOOLED (set by Neon).
 */
export function schemaUrl(schema: string, poolSize = 2): string {
  const base = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set");
  const u = new URL(base);
  u.searchParams.set("schema", schema);
  u.searchParams.set("connection_limit", String(poolSize));
  return u.toString();
}

/** `prisma migrate deploy` against `schema` (creates the schema if missing). */
export function migrateSchema(schema: string): Promise<void> {
  if (!SCHEMA_RE.test(schema)) return Promise.reject(new Error(`Invalid schema name: ${schema}`));
  const cli = path.join(process.cwd(), "node_modules", "prisma", "build", "index.js");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "migrate", "deploy", "--schema", path.join(process.cwd(), "prisma", "schema.prisma")], {
      env: {
        ...process.env,
        DATABASE_URL: schemaUrl(schema),
        PRISMA_HIDE_UPDATE_MESSAGE: "1",
        CHECKPOINT_DISABLE: "1",
        // Serverless functions (Vercel) have a read-only filesystem except /tmp; the CLI may cache there.
        ...(process.env.VERCEL ? { HOME: "/tmp", XDG_CACHE_HOME: "/tmp" } : {}),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`migrate deploy failed for schema ${schema} (exit ${code}):\n${out.slice(-2000)}`))));
  });
}
