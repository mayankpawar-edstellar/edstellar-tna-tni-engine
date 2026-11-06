// One-shot provisioning for a deployment (e.g. Render + Postgres). Idempotent.
// Multi-tenant layout: runs prisma/migrate-all.ts, which migrates the platform registry, the
// legacy public schema and every onboarded organisation's schema, and makes sure the Edstellar
// staff account exists. Organisations are created ONLY through /onboard — there are no shared
// bootstrap logins any more.
import { execSync } from "child_process";

console.log("Provision: migrating platform + organisation schemas…");
execSync("npx tsx prisma/migrate-all.ts", { stdio: "inherit" });
console.log("Provision: complete.");
