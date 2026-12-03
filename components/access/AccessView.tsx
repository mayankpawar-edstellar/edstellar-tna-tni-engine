import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can, ACTIONS, ACTION_LABELS, permissionCode, effectiveCode, lockedReason, roleSummary, type Action } from "@/lib/auth/rbac";
import { ROLE_LIST, ROLE_META, navForPortal, homeForPortal, NAV_LABELS } from "@/lib/constants";
import { getOrgSettings } from "@/lib/settings";
import { getSignInSettings, DEFAULT_SIGNIN } from "@/lib/auth/signin";
import { DEFAULT_SETTINGS } from "@/lib/rules";
import { PageHeader } from "@/components/PageHeader";
import { AccessClient, type AccessData } from "@/components/access/AccessClient";
import { isHrAuthority } from "@/lib/auth/rbac";
import { tx } from "@/lib/i18n/config";
import { getT } from "@/lib/i18n/server";

const PORTAL_LABEL: Record<string, string> = { admin: tx("Admin portal"), department: tx("Department Head portal"), manager: tx("Manager portal"), employee: tx("Employee portal") };

export async function AccessView() {
  const user = await requireUser();
  const t = await getT();
  const org = await getActiveOrg();

  const [users, employees, overrides, settings, signIn] = await Promise.all([
    prisma.user.findMany({ where: { isPlatformStaff: false }, orderBy: { createdAt: "asc" }, include: { employee: { select: { fullName: true } } } }),
    org ? prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { id: true, fullName: true, department: true }, orderBy: { fullName: "asc" } }) : Promise.resolve([]),
    org ? prisma.permissionOverride.findMany({ where: { organisationId: org.id, status: { in: ["active", "pending"] } } }) : Promise.resolve([]),
    org ? getOrgSettings(org.id) : Promise.resolve(DEFAULT_SETTINGS),
    org ? getSignInSettings(org.id) : Promise.resolve(DEFAULT_SIGNIN),
  ]);
  const pending = new Map(overrides.filter((o) => o.status === "pending").map((o) => [`${o.action}|${o.role}`, o]));

  // Roles & scope is generated from the (effective) §11.3 matrix + the role's portal menu.
  const roleViews: AccessData["roleViews"] = ROLE_LIST.map((r) => {
    const meta = ROLE_META[r];
    const s = roleSummary(r, meta.scope);
    const portalName = PORTAL_LABEL[meta.portal] ? t(PORTAL_LABEL[meta.portal]) : meta.portal;
    const homeName = NAV_LABELS[homeForPortal(meta.portal)] ? t(NAV_LABELS[homeForPortal(meta.portal)]) : homeForPortal(meta.portal);
    const nav = navForPortal(meta.portal).flatMap((g) => g.items.map((i) => t(i.label)));
    return {
      id: r, label: t(meta.label), users: users.filter((u) => u.role === r && u.status !== "Deactivated").length,
      scopeText: t(s.scopeText),
      appears: meta.portal === "admin"
        ? t("{portal} · opens on {home} (menu items shown according to the permissions below)", { portal: portalName, home: homeName })
        : t("{portal} · opens on {home} · {screens}", { portal: portalName, home: homeName, screens: nav.join(", ") }),
      groups: s.groups.map((g) => ({ level: t(g.level), items: g.items.map((i) => ({ label: t(i.label), code: i.code, scope: i.scope ? t(i.scope) : i.scope })) })),
    };
  });

  const canManage = can(user.role, "users.manage", "F");
  const isHr = isHrAuthority(user.role);
  const data: AccessData = {
    canManage,
    isHr,
    canSeeUsers: canManage || isHr,
    meId: user.id,
    roles: ROLE_LIST.map((r) => ({ id: r, label: t(ROLE_META[r].label), scope: ROLE_META[r].scope, portal: ROLE_META[r].portal })),
    assignable: ROLE_LIST.filter((r) => r !== "SUPER_ADMIN" && (r !== "ADMIN" || user.role === "SUPER_ADMIN" || !!user.isPlatformStaff)),
    roleViews,
    matrix: (ACTIONS as readonly Action[]).map((a) => ({
      action: a, label: t(ACTION_LABELS[a]),
      cells: ROLE_LIST.map((r) => {
        const p = pending.get(`${a}|${r}`);
        return { role: r, def: permissionCode(r, a), eff: effectiveCode(r, a), locked: lockedReason(a, r) ? t(lockedReason(a, r)!) : null, pending: p ? { code: p.code, by: p.requestedByName ?? "—" } : null };
      }),
    })),
    users: canManage || isHr ? users.map((u) => ({
      id: u.id, name: u.name, email: u.email, role: u.role, status: (u.status as "Invited" | "Active" | "Deactivated") ?? (u.active ? "Active" : "Deactivated"),
      previousRole: u.previousRole, employeeId: u.employeeId, employeeName: u.employee?.fullName ?? null,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      inviteExpires: u.inviteExpires ? u.inviteExpires.toISOString() : null,
    })) : [],
    employees: canManage ? employees.map((e) => ({ id: e.id, name: `${e.fullName}${e.department ? ` · ${e.department}` : ""}` })) : [],
    settings: { managerRatingVisible: settings.managerRatingVisible, employeeIdpStatus: settings.employeeIdpStatus },
    signIn,
    hasOrg: !!org,
  };
  return (
    <>
      <PageHeader title={t("Users & Access")} subtitle={t("Invite people, assign roles and data scope, and manage permissions and sign-in. Row-level scope is enforced at the data layer: managers see their team, department heads their department (BRD §11).")} />
      <AccessClient data={data} />
    </>
  );
}
