// One-shot provisioning for a fresh deployment (e.g. Render + Postgres). Idempotent.
// The system ships EMPTY (BRD §10.1: "empty business DB — real Setup / Import / Framework flows
// create the data"): provisioning only ensures the bootstrap login accounts exist, then leaves
// the business database blank so the client's own uploaded file is the sole source of data.
//
// To load the HSBC demo dataset instead (development/showcase), run it explicitly:
//   npm run db:import-hsbc && npm run db:seed:fgd && npm run db:derive && npm run db:seed:calibration
import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";

const prisma = new PrismaClient();

async function main() {
  console.log("Provision: ensuring bootstrap login accounts (business DB left empty)…");
  const run = (file: string) => execSync(`npx tsx ${file}`, { stdio: "inherit" });
  run("prisma/seed.ts"); // idempotent upsert of the six role accounts
  const orgs = await prisma.organisation.count().catch(() => 0);
  console.log(`Provision: complete. Business DB has ${orgs} organisation(s) — empty system ready for Setup + Data Import.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
