import { requireStaff } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { platformDb } from "@/lib/db/prisma";
import { tenantStats, type TenantStats } from "@/lib/platform/tenants";
import { mailConfigured } from "@/lib/mail";
import { EdstellarClient, type TenantRowView } from "@/components/edstellar/EdstellarClient";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const t = await getT();
  return { title: t("Organisations · Edstellar portal") };
}

// Edstellar portal: every onboarded organisation, with status and progress.
export default async function EdstellarPortal() {
  const staff = await requireStaff();
  const tenants = await platformDb().tenant.findMany({ orderBy: { createdAt: "desc" } });
  const rows: TenantRowView[] = await Promise.all(
    tenants.map(async (t) => {
      let stats: TenantStats | null = null;
      let statsError: string | null = null;
      if (t.status === "active" || t.status === "suspended") {
        try { stats = await tenantStats(t.schemaName); } catch (e) { statsError = e instanceof Error ? e.message.split("\n")[0] : String(e); }
      }
      let details: Record<string, unknown> = {};
      try { details = t.detailsJson ? JSON.parse(t.detailsJson) : {}; } catch { /* ignore */ }
      return {
        id: t.id, name: stats?.orgName || t.name, status: t.status,
        plan: t.plan === "trial" ? "trial" : "enterprise", upgradeRequestedAt: t.upgradeRequestedAt?.toISOString() ?? null,
        paidAt: t.paidAt?.toISOString() ?? null, paymentRef: t.paymentRef, industry: stats?.industry || t.industry,
        createdAt: t.createdAt.toISOString(), legacy: t.schemaName === "public", error: t.error, statsError,
        superAdminName: stats?.superAdmin?.name ?? t.superAdminName, superAdminEmail: stats?.superAdmin?.email ?? t.superAdminEmail,
        superAdminStatus: stats?.superAdmin?.status ?? null,
        superAdminLastLogin: stats?.superAdmin?.lastLoginAt?.toISOString() ?? null,
        stats: stats && { employees: stats.employees, users: stats.users, activeUsers: stats.activeUsers, invitedUsers: stats.invitedUsers, profilesDone: stats.profilesDone, setupComplete: stats.setupComplete, frameworkLocked: stats.frameworkLocked, cycleName: stats.cycleName },
        details,
      };
    })
  );
  return <EdstellarClient staff={staff} rows={rows} mailOn={mailConfigured()} />;
}
