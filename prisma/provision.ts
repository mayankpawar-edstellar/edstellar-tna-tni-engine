// One-shot provisioning for a fresh deployment (e.g. Render + Postgres). Idempotent: it seeds the
// full HSBC dataset only when the database is empty, so redeploys never wipe live data.
// Order: bootstrap users → HSBC import (org, framework, employees, ratings) → focus groups &
// themes → derived TNI programmes + locked calendar.
import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";

const prisma = new PrismaClient();

async function main() {
  const orgCount = await prisma.organisation.count().catch(() => 0);
  if (orgCount > 0) {
    console.log("Provision: an organisation already exists — skipping seed (idempotent).");
    return;
  }
  console.log("Provision: empty database — seeding the HSBC dataset…");
  const run = (file: string) => execSync(`npx tsx ${file}`, { stdio: "inherit" });
  run("prisma/seed.ts");
  run("prisma/import-hsbc.ts");
  run("prisma/seed-fgd-hsbc.ts");
  run("prisma/derive-artifacts.ts");
  console.log("Provision: complete.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
