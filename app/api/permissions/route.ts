import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, ForbiddenError } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { ACTIONS, ACTION_LABELS, codeRank, lockedReason, normaliseCode, permissionCode, effectiveCode, type Action } from "@/lib/auth/rbac";
import { loadPermissionOverrides } from "@/lib/auth/overrides";
import { isRole, ROLE_LIST, ROLE_META, type Role } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { isHrAuthority } from "@/lib/auth/rbac";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Permission screen (BRD §11.6, v2.1). The §11.3 matrix with the same codes.
//  - Programme Admin may TIGHTEN a cell: applies immediately.
//  - WIDENING beyond the §11.3 default is stored "pending" until the HR Head approves or rejects it.
//  - Scope suffixes (/D, /T, /O) are preserved on edit; separation-of-duty cells cannot be edited.
//  - Every cell change is audited (row, role, from → to); enforcement reloads the rbac cache.

function viewer(role: Role) {
  return role === "PROGRAM_ADMIN" || isHrAuthority(role);
}

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    if (!viewer(user.role)) throw new ForbiddenError(tx("Only the Programme Admin and HR Head can view the permission screen."));
    const org = await getActiveOrg();
    const overrides = org ? await prisma.permissionOverride.findMany({ where: { organisationId: org.id } }) : [];
    return NextResponse.json({
      roles: ROLE_LIST,
      rows: (ACTIONS as readonly Action[]).map((a) => ({
        action: a, label: ACTION_LABELS[a],
        cells: ROLE_LIST.map((r) => ({ role: r, default: permissionCode(r, a), effective: effectiveCode(r, a), locked: lockedReason(a, r) })),
      })),
      overrides,
    });
  });
}

const schema = z.object({
  op: z.enum(["set", "reset", "approve", "reject"]),
  row: z.string(),
  role: z.string(),
  level: z.string().optional(), // "F" | "A" | "E" | "V" | "-" (suffix is re-applied server side)
});

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const { op, row, role, level } = parsed.data;
    if (!(ACTIONS as readonly string[]).includes(row) || !isRole(role)) return NextResponse.json({ error: t("Unknown row or role") }, { status: 400 });
    const action = row as Action;
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });

    const locked = lockedReason(action, role);
    if (locked) return NextResponse.json({ error: t("This cell cannot be overridden: {locked}.", { locked }) }, { status: 400 });

    const where = { organisationId_action_role: { organisationId: org.id, action, role } };
    const existing = await prisma.permissionOverride.findUnique({ where });
    const def = permissionCode(role, action);
    const cellName = `${ACTION_LABELS[action]} · ${ROLE_META[role].label}`;
    const fromCode = effectiveCode(role, action);

    if (op === "approve" || op === "reject") {
      // HR Head decides widening requests (separation: the requester cannot approve their own widening).
      if (!isHrAuthority(user.role)) throw new ForbiddenError(tx("Only the HR Head can approve or reject a widening request."));
      if (!existing || existing.status !== "pending") return NextResponse.json({ error: t("No pending request for this cell.") }, { status: 400 });
      if (op === "approve") {
        await prisma.permissionOverride.update({ where, data: { status: "active", approvedByName: user.name } });
        await logActivity({ actor: user, category: "Access", action: `Approved permission widening — ${cellName}: ${fromCode} → ${existing.code}`, entityType: "PermissionOverride", entityId: existing.id, before: { row: action, role, code: fromCode }, after: { row: action, role, code: existing.code } });
      } else {
        await prisma.permissionOverride.update({ where, data: { status: "rejected", approvedByName: user.name } });
        await logActivity({ actor: user, category: "Access", action: `Rejected permission widening — ${cellName}: stays ${fromCode} (requested ${existing.code})`, entityType: "PermissionOverride", entityId: existing.id, before: { row: action, role, code: fromCode, requested: existing.code }, after: { row: action, role, code: fromCode } });
      }
      await loadPermissionOverrides();
      return NextResponse.json({ ok: true });
    }

    // set / reset — Programme Admin (user management, full).
    assertCan(user, "users.manage", "F");

    if (op === "reset") {
      if (existing) await prisma.permissionOverride.delete({ where });
      await logActivity({ actor: user, category: "Access", action: `Reset permission cell to the §11.3 default — ${cellName}: ${fromCode} → ${def}`, entityType: "PermissionOverride", entityId: existing?.id, before: { row: action, role, code: fromCode }, after: { row: action, role, code: def } });
      await loadPermissionOverrides();
      return NextResponse.json({ ok: true, status: "default", code: def });
    }

    const code = normaliseCode(action, role, level ?? "");
    if (!code) return NextResponse.json({ error: t("Level must be F, A, E, V or -.") }, { status: 400 });
    if (code.startsWith("A") && !def.startsWith("A")) {
      return NextResponse.json({ error: t("Approve rights cannot be granted by override (no prepare-and-approve on the same artifact).") }, { status: 400 });
    }

    if (code === def) {
      // Back to the default — clear any override (active or pending).
      if (existing) await prisma.permissionOverride.delete({ where });
      await logActivity({ actor: user, category: "Access", action: `Permission cell restored to default — ${cellName}: ${fromCode} → ${def}`, entityType: "PermissionOverride", entityId: existing?.id, before: { row: action, role, code: fromCode }, after: { row: action, role, code: def } });
      await loadPermissionOverrides();
      return NextResponse.json({ ok: true, status: "default", code });
    }

    const widening = codeRank(code) > codeRank(def);
    const status = widening ? "pending" : "active";
    const saved = await prisma.permissionOverride.upsert({
      where,
      create: { organisationId: org.id, action, role, code, status, requestedByName: user.name, approvedByName: widening ? null : user.name },
      update: { code, status, requestedByName: user.name, approvedByName: widening ? null : user.name },
    });
    if (widening) {
      await logActivity({ actor: user, category: "Access", action: `Requested permission widening (awaiting HR Head) — ${cellName}: ${fromCode} → ${code}`, entityType: "PermissionOverride", entityId: saved.id, before: { row: action, role, code: fromCode }, after: { row: action, role, code, status: "pending" } });
      await notify({
        event: "permission.widen.requested",
        title: tx("Permission widening awaiting your approval"),
        body: `${user.name} asked to widen "${ACTION_LABELS[action]}" for ${ROLE_META[role].label} from ${def} to ${code}. Review it on Users & Access → Permissions.`,
        recipientRoles: ["HR_HEAD"],
        link: "access?tab=permissions",
      });
    } else {
      await logActivity({ actor: user, category: "Access", action: `Tightened permission — ${cellName}: ${fromCode} → ${code}`, entityType: "PermissionOverride", entityId: saved.id, before: { row: action, role, code: fromCode }, after: { row: action, role, code } });
    }
    await loadPermissionOverrides();
    return NextResponse.json({ ok: true, status, code });
  });
}
