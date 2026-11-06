import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { can } from "@/lib/auth/rbac";
import { getActiveOrg } from "@/lib/org";
import { getOrgSettings } from "@/lib/settings";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { INTERVENTIONS } from "@/lib/rules";

// Development-plan lines (BRD §6.10, v2.1). Line status (Not started / In progress / Done), action and
// target quarter are updated by the employee's manager (idp.edit "E", in scope). The employee's own
// view is read-only, or may propose a status when OrgSettings.employeeIdpStatus = "propose" (pending
// the manager's decision). Department Heads are view-only (decision 8). Changes log "Development Plans".
const STATUS = z.enum(["Not started", "In progress", "Done"]);
const patchSchema = z.object({
  employeeId: z.string(),
  itemType: z.enum(["skill", "competency"]),
  itemKey: z.string(),
  itemName: z.string(),
  status: STATUS.optional(),
  action: z.enum(INTERVENTIONS).optional(),
  quarter: z.enum(["Q1", "Q2", "Q3", "Q4"]).optional(),
  proposedStatus: STATUS.optional(),
  proposal: z.enum(["accept", "reject"]).optional(),
});

export async function PATCH(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "idp.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const d = patchSchema.parse(await req.json());
    if (!(await canAccessEmployee(user, d.employeeId))) return NextResponse.json({ error: "Not in your scope." }, { status: 403 });
    const emp = await prisma.employee.findFirst({ where: { id: d.employeeId, organisationId: org.id }, select: { fullName: true } });
    if (!emp) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    const where = { organisationId_employeeId_itemType_itemKey: { organisationId: org.id, employeeId: d.employeeId, itemType: d.itemType, itemKey: d.itemKey } };
    const existing = await prisma.idpItem.findUnique({ where });
    const base = { organisationId: org.id, employeeId: d.employeeId, itemType: d.itemType, itemKey: d.itemKey, itemName: d.itemName };
    const own = user.employeeId === d.employeeId;

    // Employee proposes a status on their own plan (only when configured).
    if (d.proposedStatus) {
      const settings = await getOrgSettings(org.id);
      if (!own || settings.employeeIdpStatus !== "propose") return NextResponse.json({ error: "Your plan is read-only — your manager updates line status." }, { status: 403 });
      await prisma.idpItem.upsert({ where, update: { proposedStatus: d.proposedStatus }, create: { ...base, proposedStatus: d.proposedStatus } });
      await logActivity({ actor: user, category: "Development Plans", action: `Proposed status "${d.proposedStatus}" for ${d.itemName} (${emp.fullName}) — pending manager`, entityType: "IdpItem", entityId: existing?.id ?? d.itemKey, before: existing?.status ?? "Not started", after: d.proposedStatus });
      return NextResponse.json({ ok: true });
    }

    // Manager for their team.
    if (own || !can(user.role, "idp.edit", "E")) return NextResponse.json({ error: "Only the employee's manager can update plan lines." }, { status: 403 });

    if (d.proposal) {
      if (!existing?.proposedStatus) return NextResponse.json({ error: "No pending proposal." }, { status: 409 });
      const next = d.proposal === "accept" ? existing.proposedStatus : existing.status;
      await prisma.idpItem.update({ where, data: { status: next, proposedStatus: null, updatedByName: user.name } });
      await logActivity({ actor: user, category: "Development Plans", action: `${d.proposal === "accept" ? "Accepted" : "Rejected"} proposed status "${existing.proposedStatus}" for ${d.itemName} (${emp.fullName})`, entityType: "IdpItem", entityId: existing.id, before: existing.status, after: next });
      return NextResponse.json({ ok: true });
    }

    const data: Record<string, string> = {};
    if (d.status) data.status = d.status;
    if (d.action) data.action = d.action;
    if (d.quarter) data.quarter = d.quarter;
    if (!Object.keys(data).length) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
    const row = await prisma.idpItem.upsert({ where, update: { ...data, updatedByName: user.name }, create: { ...base, ...data, updatedByName: user.name } });
    const what = d.status ? "status" : d.action ? "action" : "target quarter";
    const before = d.status ? existing?.status ?? "Not started" : d.action ? existing?.action ?? "(default)" : existing?.quarter ?? "(default)";
    await logActivity({ actor: user, category: "Development Plans", action: `Changed ${what} of ${d.itemName} (${emp.fullName}) → ${d.status ?? d.action ?? d.quarter}`, entityType: "IdpItem", entityId: row.id, before, after: d.status ?? d.action ?? d.quarter });
    return NextResponse.json({ ok: true });
  });
}

// "Share with manager" — only the plan owner; notifies the reporting manager.
const postSchema = z.object({ action: z.literal("share"), employeeId: z.string() });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "idp.edit", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const { employeeId } = postSchema.parse(await req.json());
    if (user.employeeId !== employeeId) return NextResponse.json({ error: "Only the plan owner can share it." }, { status: 403 });
    const emp = await prisma.employee.findUnique({ where: { id: employeeId }, select: { fullName: true, managerId: true, manager: { select: { fullName: true } } } });
    if (!emp?.managerId) return NextResponse.json({ error: "You have no reporting manager to share with." }, { status: 409 });
    const mgrUser = await prisma.user.findUnique({ where: { employeeId: emp.managerId }, select: { id: true } });
    if (mgrUser) {
      await notify({ event: "idp.shared", title: `${emp.fullName} shared their development plan`, body: "Review the plan and update line status.", recipientIds: [mgrUser.id], payload: { employeeId }, link: `mgr_plans?emp=${employeeId}` });
    }
    await logActivity({ actor: user, category: "Development Plans", action: `Shared development plan with ${emp.manager?.fullName ?? "manager"}${mgrUser ? "" : " (manager has no user account — not notified)"}`, entityType: "Employee", entityId: employeeId });
    return NextResponse.json({ ok: true, notified: !!mgrUser });
  });
}
