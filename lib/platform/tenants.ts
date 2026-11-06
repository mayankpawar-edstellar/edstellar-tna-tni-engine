// Organisation (tenant) lifecycle: provisioning a new schema, status changes, per-tenant stats.
import "server-only";
import { randomBytes } from "crypto";
import { platformDb, clientForSchema, invalidateTenant } from "@/lib/db/prisma";
import { migrateSchema, SCHEMA_RE } from "@/lib/platform/migrate";

export function newSchemaName(): string {
  return "org_" + randomBytes(6).toString("hex");
}

/** Create the Postgres schema for a tenant and apply every migration to it. */
export async function provisionSchema(schema: string): Promise<void> {
  if (!SCHEMA_RE.test(schema) || schema === "platform" || schema === "public") throw new Error("Invalid schema name");
  await platformDb().$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
  await migrateSchema(schema);
}

export async function setTenantStatus(tenantId: string, status: "active" | "suspended") {
  await platformDb().tenant.update({ where: { id: tenantId }, data: { status, ...(status === "active" ? { activatedAt: new Date() } : {}) } });
  invalidateTenant(tenantId);
}

export interface TenantStats {
  employees: number;
  users: number;
  activeUsers: number;
  invitedUsers: number;
  profilesDone: number;
  setupComplete: boolean;
  frameworkLocked: boolean;
  orgName: string | null;
  industry: string | null;
  cycleName: string | null;
  superAdmin: { name: string; email: string; status: string; lastLoginAt: Date | null } | null;
}

/** Headline numbers for one organisation, read straight from its schema. */
export async function tenantStats(schema: string): Promise<TenantStats> {
  const db = clientForSchema(schema);
  const [org, employees, users, activeUsers, invitedUsers, profilesDone, fw, sa] = await Promise.all([
    db.organisation.findFirst({ orderBy: { createdAt: "desc" }, select: { name: true, industry: true, cycleName: true, setupComplete: true } }),
    db.employee.count({ where: { active: true } }),
    db.user.count({ where: { isPlatformStaff: false } }),
    db.user.count({ where: { isPlatformStaff: false, status: "Active" } }),
    db.user.count({ where: { isPlatformStaff: false, status: "Invited" } }),
    db.user.count({ where: { isPlatformStaff: false, profileCompletedAt: { not: null } } }),
    db.frameworkVersion.findFirst({ where: { current: true }, orderBy: { createdAt: "desc" }, select: { status: true } }),
    db.user.findFirst({ where: { role: "SUPER_ADMIN" }, orderBy: { createdAt: "asc" }, select: { name: true, email: true, status: true, lastLoginAt: true } }),
  ]);
  return {
    employees, users, activeUsers, invitedUsers, profilesDone,
    setupComplete: !!org?.setupComplete, frameworkLocked: fw?.status === "locked",
    orgName: org?.name ?? null, industry: org?.industry ?? null, cycleName: org?.cycleName ?? null,
    superAdmin: sa,
  };
}
