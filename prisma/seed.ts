// Bootstrap seed — creates login accounts only. NO business/cycle data (empty-DB start:
// the org, employees, framework, survey etc. are created by the real Setup → Import → Framework
// flows). Idempotent (upsert by email). Re-run with `npm run db:seed`.
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// One account per role so the RBAC/portal foundation can be verified immediately.
// The Programme Admin is the primary bootstrap; the rest are dev preview accounts you can
// delete once real users are created via Users & Access.
const DEV_PASSWORD = "Password123!";

const ACCOUNTS: { email: string; name: string; role: string }[] = [
  { email: "admin@edstellar.local", name: "Programme Admin", role: "PROGRAM_ADMIN" },
  { email: "hr@edstellar.local", name: "HR Head", role: "HR_HEAD" },
  { email: "depthead@edstellar.local", name: "Department Head", role: "DEPT_HEAD" },
  { email: "manager@edstellar.local", name: "Team Manager", role: "MANAGER" },
  { email: "employee@edstellar.local", name: "Employee User", role: "EMPLOYEE" },
  { email: "facilitator@edstellar.local", name: "FG Facilitator", role: "FACILITATOR" },
];

async function main() {
  const passwordHash = await bcrypt.hash(DEV_PASSWORD, 10);

  for (const acc of ACCOUNTS) {
    await prisma.user.upsert({
      where: { email: acc.email },
      update: { name: acc.name, role: acc.role, active: true },
      create: { email: acc.email, name: acc.name, role: acc.role, passwordHash },
    });
  }

  console.log("Seeded bootstrap accounts (password for all: " + DEV_PASSWORD + "):");
  ACCOUNTS.forEach((a) => console.log(`  ${a.role.padEnd(14)} ${a.email}`));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
