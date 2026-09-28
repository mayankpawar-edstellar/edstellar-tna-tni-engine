import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan, canAccessEmployee } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { snapHalf } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";

// Rating calibration actions (BRD §6.4b, v1.9). Department Head only, within their department.
// Non-blocking and attributed: calibration never overwrites the manager's original rating.
const schema = z.object({
  action: z.enum(["calibrate", "send_back", "undo", "clear"]),
  employeeId: z.string(),
  itemType: z.enum(["skill", "competency"]),
  itemKey: z.string(),
  level: z.number().min(1).max(4).optional(), // calibrate: the adjusted level (half-steps)
  reason: z.string().optional(), // calibrate: framework-anchored reason / send_back: comment
});

async function itemName(organisationId: string, itemType: string, itemKey: string): Promise<string> {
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
  if (mgrUser) await notify({ event, title, body, recipientIds: [mgrUser.id] });
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "rating.calibrate", "E"); // Department Head only
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });

    const d = schema.parse(await req.json());
    if (!(await canAccessEmployee(user, d.employeeId))) {
      return NextResponse.json({ error: "That employee is not in your department." }, { status: 403 });
    }
    const emp = await prisma.employee.findUnique({ where: { id: d.employeeId }, select: { fullName: true, managerId: true } });
    if (!emp) return NextResponse.json({ error: "Unknown employee." }, { status: 404 });
    const managerName = emp.managerId ? (await prisma.employee.findUnique({ where: { id: emp.managerId }, select: { fullName: true } }))?.fullName ?? "—" : "—";
    const uniqueWhere = { organisationId_employeeId_itemType_itemKey: { organisationId: org.id, employeeId: d.employeeId, itemType: d.itemType, itemKey: d.itemKey } };

    // Undo / clear — remove the calibration record (history remains in the Activity Log).
    if (d.action === "undo" || d.action === "clear") {
      const existing = await prisma.ratingCalibration.findUnique({ where: uniqueWhere });
      if (!existing) return NextResponse.json({ ok: true, removed: false });
      await prisma.ratingCalibration.delete({ where: uniqueWhere });
      const label = await itemName(org.id, d.itemType, d.itemKey);
      await logActivity({ actor: user, category: "Calibration", action: existing.action === "calibrate" ? `Reverted calibration on ${existing.employeeName}'s "${label}" rating` : `Cleared send-back on ${existing.employeeName}'s "${label}" rating`, entityType: "RatingCalibration", entityId: existing.id });
      return NextResponse.json({ ok: true, removed: true });
    }

    // Sequencing: a rating that hasn't been submitted by the manager cannot be calibrated.
    const original = await originalManagerRating(org.id, d.employeeId, d.itemType, d.itemKey);
    if (original == null) {
      return NextResponse.json({ error: "The manager hasn't submitted this rating yet — it can't be calibrated." }, { status: 409 });
    }
    const label = await itemName(org.id, d.itemType, d.itemKey);

    if (d.action === "calibrate") {
      if (d.level == null) return NextResponse.json({ error: "Choose a calibrated level." }, { status: 400 });
      const value = Math.min(4, Math.max(1, snapHalf(d.level)));
      const reason = (d.reason ?? "").trim();
      if (reason.length < 8) return NextResponse.json({ error: "A reason referencing the level anchors is required." }, { status: 400 });
      const rec = await prisma.ratingCalibration.upsert({
        where: uniqueWhere,
        update: { action: "calibrate", originalLevel: original, calibratedLevel: value, reason, byUserId: user.id, byName: user.name, managerName, employeeName: emp.fullName, itemName: label, createdAt: new Date() },
        create: { organisationId: org.id, employeeId: d.employeeId, employeeName: emp.fullName, itemType: d.itemType, itemKey: d.itemKey, itemName: label, managerName, action: "calibrate", originalLevel: original, calibratedLevel: value, reason, byUserId: user.id, byName: user.name },
      });
      await logActivity({ actor: user, category: "Calibration", action: `Calibrated ${emp.fullName}'s "${label}" rating ${original}→${value} (${managerName}'s) — ${reason}`, entityType: "RatingCalibration", entityId: rec.id, before: { level: original }, after: { level: value } });
      await notifyManager(d.employeeId, "rating.calibrated", "A rating you submitted was calibrated", `${user.name} adjusted your rating of ${emp.fullName} on "${label}" from ${original} to ${value}. Your original rating is preserved. Reason: ${reason}`);
      return NextResponse.json({ ok: true, action: "calibrate", level: value });
    }

    // send_back
    const comment = (d.reason ?? "").trim();
    if (comment.length < 5) return NextResponse.json({ error: "Add a note for the manager." }, { status: 400 });
    const rec = await prisma.ratingCalibration.upsert({
      where: uniqueWhere,
      update: { action: "send_back", originalLevel: original, calibratedLevel: null, reason: comment, byUserId: user.id, byName: user.name, managerName, employeeName: emp.fullName, itemName: label, createdAt: new Date() },
      create: { organisationId: org.id, employeeId: d.employeeId, employeeName: emp.fullName, itemType: d.itemType, itemKey: d.itemKey, itemName: label, managerName, action: "send_back", originalLevel: original, calibratedLevel: null, reason: comment, byUserId: user.id, byName: user.name },
    });
    await logActivity({ actor: user, category: "Calibration", action: `Sent ${emp.fullName}'s "${label}" rating back to ${managerName} to revise — ${comment}`, entityType: "RatingCalibration", entityId: rec.id });
    await notifyManager(d.employeeId, "rating.sentback", "A rating you submitted was sent back", `${user.name} asked you to reconsider your rating of ${emp.fullName} on "${label}". Note: ${comment}`);
    return NextResponse.json({ ok: true, action: "send_back" });
  });
}
