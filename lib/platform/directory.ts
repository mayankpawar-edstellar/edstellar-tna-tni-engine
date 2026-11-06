// Login routing: which organisation an email signs in to. The UserDirectory table (platform
// schema) is the fast path; when it has no entry (or a stale one) every active organisation is
// searched and the directory is repaired, so users created by any code path can still sign in.
import "server-only";
import { platformDb, clientForSchema } from "@/lib/db/prisma";

export async function registerEmail(email: string, tenantId: string) {
  const e = email.trim().toLowerCase();
  if (!e) return;
  await platformDb().userDirectory.upsert({ where: { email: e }, update: { tenantId }, create: { email: e, tenantId } });
}

export async function registerEmails(emails: string[], tenantId: string) {
  for (const e of emails) await registerEmail(e, tenantId);
}

/** Is this email already used by any organisation user or by Edstellar staff? */
export async function emailInUse(email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (await platformDb().platformUser.findUnique({ where: { email: e }, select: { id: true } })) return true;
  return (await findTenantsForEmail(e)).length > 0;
}

/** Organisations (tenant ids) holding a user with this email — directory first, then a scan. */
export async function findTenantsForEmail(email: string): Promise<string[]> {
  const e = email.trim().toLowerCase();
  const db = platformDb();
  const hit = await db.userDirectory.findUnique({ where: { email: e } });
  if (hit) {
    const t = await db.tenant.findUnique({ where: { id: hit.tenantId }, select: { schemaName: true } });
    if (t && (await clientForSchema(t.schemaName).user.findUnique({ where: { email: e }, select: { id: true } }))) return [hit.tenantId];
  }
  const tenants = await db.tenant.findMany({ where: { status: { in: ["active", "suspended"] } }, select: { id: true, schemaName: true } });
  const found: string[] = [];
  for (const t of tenants) {
    try {
      if (await clientForSchema(t.schemaName).user.findUnique({ where: { email: e }, select: { id: true } })) found.push(t.id);
    } catch (err) {
      console.error(`[directory] lookup failed in ${t.schemaName}`, err);
    }
  }
  if (found.length) await registerEmail(e, found[0]);
  else if (hit) await db.userDirectory.delete({ where: { email: e } }).catch(() => undefined);
  return found;
}
