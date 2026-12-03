import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { snapHalf } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Rating calibration actions (BRD §6.4b, v2.1). Department Head only, within their department.
// Non-blocking and attributed: calibration never overwrites the manager's original rating.
// An item holds ONE active action at a time — calibrated or sent back (a different action → 409).
// A send-back stays open until the manager updates that rating (respond route) or the Department
// Head clears it; undo and clear are logged.
const schema = z.object({
  action: z.enum(["calibrate", "send_back", "undo", "clear"]),
  employeeId: z.string(),
  itemType: z.enum(["skill", "competency"]),
  itemKey: z.string(),
  level: z.number().optional(), // calibrate: the adjusted level (seven-point scale)
  reason: z.string().optional(), // calibrate: framework-anchored reason / send_back: comment
});

// Exact BRD messages.
const MSG_LEVEL = tx("Choose a calibrated level.");
const MSG_REASON = tx("A reason referencing the level anchors is required.");
const MSG_NOTE = tx("Add a note for the manager.");
const OK_CAL = tx("Calibration recorded — original kept, manager notified, logged.");
const OK_SEND = tx("Sent back to the manager to revise.");

async function itemName(itemType: string, itemKey: string): Promise<string> {
  if (itemType === "skill") return (await prisma.skill.findUnique({ where: { id: itemKey } }))?.name ?? "(skill)";
  return (await prisma.competency.findUnique({ where: { id: itemKey } }))?.name ?? "(competency)";
}

/** The manager's original rating for (employee, item) from the latest submitted manager response. */
async function originalManagerRating(organisationId: string, employeeId: string, itemType: string, itemKey: string): Promise<number | null> {
  const survey = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  if (!survey) return null;
  const resp = await prisma.surveyResponse.findFirst({ where: { surveyId: survey.id, employeeId, raterType: "manager", status: "submitted" }, include: { ratings: true } });
  if (!resp) return null;
  return resp.ratings.find((r) => r.itemType === itemType && r.itemKey === itemKey)?.level ?? null;
}

/** Notify the manager whose rating was calibrated / sent back. */
async function notifyManager(employeeId: string, event: string, title: string, body: string) {
  const emp = await prisma.employee.findUnique({ where: { id: employeeId }, select: { managerId: true } });
  if (!emp?.managerId) return;
  const mgrUser = await prisma.user.findFirst({ where: { employeeId: emp.managerId }, select: { id: true } });
  if (mgrUser) await notify({ event, title, body, recipientIds: [mgrUser.id], link: "mgr_assess" });
}

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "rating.calibrate", "E"); // Department Head only
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });

    const d = schema.parse(await req.json());
    if (!(await canAccessEmployee(user, d.employeeId))) {
      return NextResponse.json({ error: t("That employee is not in your department.") }, { status: 403 });
    }
    const emp = await prisma.employee.findUnique({ where: { id: d.employeeId }, select: { fullName: true, managerId: true } });
    if (!emp) return NextResponse.json({ error: t("Unknown employee.") }, { status: 404 });
    const managerName = emp.managerId ? (await prisma.employee.findUnique({ where: { id: emp.managerId }, select: { fullName: true } }))?.fullName ?? "—" : "—";
    const uniqueWhere = { organisationId_employeeId_itemType_itemKey: { organisationId: org.id, employeeId: d.employeeId, itemType: d.itemType, itemKey: d.itemKey } };
    const existing = await prisma.ratingCalibration.findUnique({ where: uniqueWhere });

    // Undo (a calibration) / clear (a send-back) — remove the record; history remains in the Activity Log.
    if (d.action === "undo" || d.action === "clear") {
      if (!existing) return NextResponse.json({ ok: true, removed: false });
      const want = d.action === "undo" ? "calibrate" : "send_back";
      if (existing.action !== want) return NextResponse.json({ error: d.action === "undo" ? t("There is no calibration to undo on this item.") : t("There is no open send-back to clear on this item.") }, { status: 409 });
      await prisma.ratingCalibration.delete({ where: uniqueWhere });
      await logActivity({
        actor: user, category: "Calibration",
        action: d.action === "undo"
          ? `Undid calibration on ${existing.employeeName}'s "${existing.itemName}" rating — restored ${existing.originalLevel} (was ${existing.calibratedLevel})`
          : `Cleared send-back on ${existing.employeeName}'s "${existing.itemName}" rating`,
        entityType: "RatingCalibration", entityId: existing.id,
        before: { kind: existing.action, level: existing.calibratedLevel ?? existing.originalLevel, reason: existing.reason },
        after: { kind: d.action === "undo" ? "undo" : "send_back_cleared", orgId: org.id, employeeName: existing.employeeName, itemName: existing.itemName, level: existing.originalLevel },
      });
      if (d.action === "undo") await notifyManager(d.employeeId, "rating.calibration.undone", tx("A calibration was undone"), `${user.name} undid the calibration of your rating of ${existing.employeeName} on "${existing.itemName}". Your original rating (${existing.originalLevel}) applies again.`);
      return NextResponse.json({ ok: true, removed: true, message: d.action === "undo" ? t("Calibration undone — original restored, logged.") : t("Send-back cleared, logged.") });
    }

    // One active action per item: a different existing action must be undone / cleared first.
    if (existing && existing.action !== d.action) {
      return NextResponse.json({
        error: existing.action === "send_back"
          ? t("This item has an open send-back — it can't be calibrated until the manager updates the rating or you clear the send-back.")
          : t("This item is already calibrated — undo the calibration before sending it back."),
      }, { status: 409 });
    }

    // Sequencing: a rating that hasn't been submitted by the manager cannot be calibrated.
    const original = await originalManagerRating(org.id, d.employeeId, d.itemType, d.itemKey);
    if (original == null) {
      return NextResponse.json({ error: t("The manager hasn't submitted this rating yet — it can't be calibrated.") }, { status: 409 });
    }
    const label = await itemName(d.itemType, d.itemKey);

    if (d.action === "calibrate") {
      if (d.level == null || !Number.isFinite(d.level) || d.level < 1 || d.level > 4) return NextResponse.json({ error: t(MSG_LEVEL) }, { status: 400 });
      const value = Math.min(4, Math.max(1, snapHalf(d.level)));
      const reason = (d.reason ?? "").trim();
      if (reason.length < 8) return NextResponse.json({ error: t(MSG_REASON) }, { status: 400 });
      const rec = await prisma.ratingCalibration.upsert({
        where: uniqueWhere,
        update: { action: "calibrate", originalLevel: original, calibratedLevel: value, reason, byUserId: user.id, byName: user.name, managerName, employeeName: emp.fullName, itemName: label, createdAt: new Date() },
        create: { organisationId: org.id, employeeId: d.employeeId, employeeName: emp.fullName, itemType: d.itemType, itemKey: d.itemKey, itemName: label, managerName, action: "calibrate", originalLevel: original, calibratedLevel: value, reason, byUserId: user.id, byName: user.name },
      });
      await logActivity({
        actor: user, category: "Calibration", reason,
        action: `Calibrated ${emp.fullName}'s "${label}" rating ${original}→${value} (${managerName}'s original kept)`,
        entityType: "RatingCalibration", entityId: rec.id,
        before: { level: original }, after: { kind: "calibrate", orgId: org.id, employeeName: emp.fullName, itemName: label, level: value },
      });
      await notifyManager(d.employeeId, "rating.calibrated", tx("A rating you submitted was calibrated"), `${user.name} adjusted your rating of ${emp.fullName} on "${label}" from ${original} to ${value}. Your original rating is preserved. Reason: ${reason}`);
      return NextResponse.json({ ok: true, action: "calibrate", level: value, message: t(OK_CAL) });
    }

    // send_back
    const comment = (d.reason ?? "").trim();
    if (comment.length < 5) return NextResponse.json({ error: t(MSG_NOTE) }, { status: 400 });
    const rec = await prisma.ratingCalibration.upsert({
      where: uniqueWhere,
      update: { action: "send_back", originalLevel: original, calibratedLevel: null, reason: comment, byUserId: user.id, byName: user.name, managerName, employeeName: emp.fullName, itemName: label, createdAt: new Date() },
      create: { organisationId: org.id, employeeId: d.employeeId, employeeName: emp.fullName, itemType: d.itemType, itemKey: d.itemKey, itemName: label, managerName, action: "send_back", originalLevel: original, calibratedLevel: null, reason: comment, byUserId: user.id, byName: user.name },
    });
    await logActivity({
      actor: user, category: "Calibration", reason: comment,
      action: `Sent ${emp.fullName}'s "${label}" rating back to ${managerName} to revise`,
      entityType: "RatingCalibration", entityId: rec.id,
      before: { level: original }, after: { kind: "send_back", orgId: org.id, employeeName: emp.fullName, itemName: label, level: original },
    });
    await notifyManager(d.employeeId, "rating.sentback", tx("A rating you submitted was sent back"), `${user.name} asked you to reconsider your rating of ${emp.fullName} on "${label}". Note: ${comment}`);
    return NextResponse.json({ ok: true, action: "send_back", message: t(OK_SEND) });
  });
}
