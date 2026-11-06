// Server-side loader for the permission-override cache used by the synchronous `can()` in rbac.ts
// (BRD §11.6 permission screen, v2.1). Loaded on first use per process, refreshed after every
// override change (via `loadPermissionOverrides()`), and re-checked on a short TTL so that a change
// made in another server process converges quickly.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { setPermissionOverrides, permissionOverridesLoadedAt } from "@/lib/auth/rbac";

const TTL_MS = 30_000;
const g = globalThis as unknown as { __permOverridesLoading?: Promise<void> };

/** (Re)load every ACTIVE override from the database into the rbac cache. */
export async function loadPermissionOverrides(): Promise<void> {
  try {
    const rows = await prisma.permissionOverride.findMany({ where: { status: "active" }, select: { action: true, role: true, code: true } });
    setPermissionOverrides(rows);
  } catch (err) {
    // Never block sign-in on the override table; fall back to the §11.3 defaults.
    console.error("[rbac] failed to load permission overrides", err);
    if (!permissionOverridesLoadedAt()) setPermissionOverrides([]);
  }
}

/** Make sure the cache is warm (cheap no-op inside the TTL). Awaited by requireUser / requireApiUser. */
export async function ensurePermissionOverrides(): Promise<void> {
  if (Date.now() - permissionOverridesLoadedAt() < TTL_MS) return;
  if (!g.__permOverridesLoading) {
    g.__permOverridesLoading = loadPermissionOverrides().finally(() => { g.__permOverridesLoading = undefined; });
  }
  await g.__permOverridesLoading;
}
