// Startup migrations for the multi-tenant layout (run before `next start`):
//   1. platform schema (Tenant / PlatformUser / UserDirectory)
//   2. legacy "public" schema — registered as an organisation when it already holds one
//   3. every onboarded organisation schema
//   4. Edstellar staff account (EDSTELLAR_ADMIN_EMAIL, default mayank.pawar@edstellar.com)
//   5. Edstellar competency & skills library seed (prisma/data/library/*.json → new items as drafts)
// Idempotent; safe on every start. Usage: tsx prisma/migrate-all.ts
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { migrateSchema, schemaUrl } from "../lib/platform/migrate";
import { seedLibrary } from "../lib/library/seed";

const PLATFORM = "platform";

async function main() {
  console.log("[migrate-all] platform schema");
  await migrateSchema(PLATFORM);
  const platform = new PrismaClient({ datasourceUrl: schemaUrl(PLATFORM) });

  console.log("[migrate-all] public schema");
  await migrateSchema("public");
  const pub = new PrismaClient({ datasourceUrl: schemaUrl("public") });
  const org = await pub.organisation.findFirst({ orderBy: { createdAt: "desc" } });
  if (org && !(await platform.tenant.findUnique({ where: { schemaName: "public" } }))) {
    const t = await platform.tenant.create({
      data: { name: org.name, schemaName: "public", status: "active", industry: org.industry, activatedAt: new Date() },
    });
    console.log(`[migrate-all] registered existing organisation "${org.name}" (public schema) as tenant ${t.id}`);
  }
  const legacy = await platform.tenant.findUnique({ where: { schemaName: "public" } });
  if (legacy) {
    for (const u of await pub.user.findMany({ where: { isPlatformStaff: false }, select: { email: true } })) {
      await platform.userDirectory.upsert({ where: { email: u.email.toLowerCase() }, update: {}, create: { email: u.email.toLowerCase(), tenantId: legacy.id } });
    }
  }
  await pub.$disconnect();

  const tenants = await platform.tenant.findMany({ where: { schemaName: { not: "public" }, status: { in: ["active", "suspended", "provisioning"] } } });
  for (const t of tenants) {
    console.log(`[migrate-all] ${t.schemaName} (${t.name})`);
    try { await migrateSchema(t.schemaName); } catch (e) { console.error(e); }
  }

  const email = (process.env.EDSTELLAR_ADMIN_EMAIL || "mayank.pawar@edstellar.com").toLowerCase();
  const name = process.env.EDSTELLAR_ADMIN_NAME || "Mayank Pawar";
  let staff = await platform.platformUser.findUnique({ where: { email } });
  if (!staff) staff = await platform.platformUser.create({ data: { email, name } });
  if (!staff.passwordHash) {
    if (process.env.EDSTELLAR_ADMIN_PASSWORD) {
      await platform.platformUser.update({ where: { id: staff.id }, data: { passwordHash: await bcrypt.hash(process.env.EDSTELLAR_ADMIN_PASSWORD, 10) } });
      console.log(`[migrate-all] Edstellar staff ${email}: password set from EDSTELLAR_ADMIN_PASSWORD`);
    } else {
      const token = randomBytes(24).toString("base64url");
      await platform.platformUser.update({ where: { id: staff.id }, data: { resetToken: token, resetExpires: new Date(Date.now() + 7 * 24 * 3600 * 1000) } });
      const base = (process.env.APP_URL || "http://localhost:3001").replace(/\/+$/, "");
      console.log(`[migrate-all] Edstellar staff ${email} has no password yet. Set it here (valid 7 days):\n  ${base}/login/reset?t=platform&token=${token}`);
    }
  }
  // 5. Edstellar competency & skills library — new seed items arrive as drafts for review.
  try {
    const lib = await seedLibrary(platform);
    if (lib.added) console.log(`[migrate-all] library: ${lib.added} new draft item(s) seeded for Edstellar review`);
  } catch (e) { console.error("[migrate-all] library seed failed:", e); }

  await platform.$disconnect();
  console.log("[migrate-all] done");
}

main().catch((e) => { console.error(e); process.exit(1); });
