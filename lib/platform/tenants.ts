// Organisation (tenant) lifecycle: provisioning a new schema, status changes, per-tenant stats.
import "server-only";
import { randomBytes } from "crypto";
import { prisma, platformDb, clientForSchema, invalidateTenant, withTenant } from "@/lib/db/prisma";
import { issueInvite } from "@/lib/auth/invites";
import { logActivity } from "@/lib/activity";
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

/** Onboarding page-1 details as stored on the Tenant row (see /api/onboard). */
export interface OnboardDetails {
  org: {
    industry: string; name: string; headcount: number; sizeBand: string; region: string; currency: string;
    cycleName: string; cycleStart: string; cycleEnd: string; sponsor: string; programmeOwner: string; primaryContact: string;
  };
  admin: { name: string; email: string; designation: string; phone: string };
}

/**
 * Create the organisation's schema from its stored onboarding details, create the Super Admin
 * (Invited), mark the tenant active and email the sign-in link. Used straight away for a Free
 * trial, and by Edstellar after payment for Enterprise. On failure the tenant is marked failed.
 */
export async function provisionTenant(tenantId: string): Promise<{ email: string; delivered: boolean; link: string }> {
  const db = platformDb();
  const tenant = await db.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const { org: o, admin } = JSON.parse(tenant.detailsJson || "{}") as OnboardDetails;
  if (!o?.name || !admin?.email) throw new Error("Onboarding details are missing.");
  await db.tenant.update({ where: { id: tenantId }, data: { status: "provisioning", error: null } });
  invalidateTenant(tenantId);
  try {
    await provisionSchema(tenant.schemaName);
    const sent = await withTenant(tenantId, async () => {
      const org = await prisma.organisation.create({
        data: {
          name: o.name, industry: o.industry, sector: o.industry,
          declaredHeadcount: o.headcount, sizeBand: o.sizeBand || null, region: o.region, currency: o.currency,
          cycleName: o.cycleName, cycleStart: o.cycleStart ? new Date(o.cycleStart) : null, cycleEnd: o.cycleEnd ? new Date(o.cycleEnd) : null,
          sponsor: o.sponsor || null, programmeOwner: o.programmeOwner || null, primaryContact: o.primaryContact || `${admin.name} <${admin.email}>`,
          setupComplete: false, status: "setup",
          extendedJson: JSON.stringify({ onboarding: { submittedAt: tenant.createdAt.toISOString(), superAdmin: admin, plan: tenant.plan } }),
        },
      });
      const u = await prisma.user.create({ data: { email: admin.email, name: admin.name, role: "SUPER_ADMIN", status: "Invited", active: true } });
      const plan = tenant.plan === "trial" ? "Free trial" : "Enterprise";
      await logActivity({ actor: null, category: "Setup", action: `Organisation "${o.name}" onboarded (${plan}) by ${admin.name} (${admin.email}) — Super Admin invited`, entityType: "Organisation", entityId: org.id });
      return issueInvite(u.id);
    });
    await db.tenant.update({ where: { id: tenantId }, data: { status: "active", activatedAt: new Date() } });
    invalidateTenant(tenantId);
    return { email: admin.email, delivered: sent.delivered, link: sent.link };
  } catch (err) {
    console.error("[onboard] provisioning failed", err);
    await db.tenant.update({ where: { id: tenantId }, data: { status: "failed", error: err instanceof Error ? err.message.slice(0, 2000) : String(err) } });
    invalidateTenant(tenantId);
    throw err;
  }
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
