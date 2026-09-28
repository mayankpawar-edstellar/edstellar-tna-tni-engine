// Seed a few rating calibrations for the Department Head's department (BRD §6.4b, v1.9) so the
// calibration queue, the manager's feedback banner, and HR oversight all have real content — and
// to demonstrate half-steps. Self-contained (no server-only imports); idempotent.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const snapHalf = (x: number) => Math.round(x * 2) / 2;

async function main() {
  const org = await prisma.organisation.findFirst();
  if (!org) { console.log("Calibration seed: no organisation — skipping."); return; }
  if ((await prisma.ratingCalibration.count({ where: { organisationId: org.id } })) > 0) {
    console.log("Calibration seed: calibrations already exist — skipping (idempotent).");
    return;
  }
  const dh = await prisma.user.findFirst({ where: { email: "depthead@edstellar.local" }, include: { employee: true } });
  if (!dh?.employee) { console.log("Calibration seed: depthead@ not linked to an employee — skipping."); return; }
  const dept = dh.employee.department;
  const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
  if (!survey) { console.log("Calibration seed: no survey — skipping."); return; }

  // Prefer employees who report to the manager@ demo account (Vikram) so the manager's
  // calibration banner is demonstrable on that login; fall back to the rest of the department.
  const managerUser = await prisma.user.findFirst({ where: { email: "manager@edstellar.local" }, select: { employeeId: true } });
  const emps0 = await prisma.employee.findMany({
    where: { organisationId: org.id, department: dept, active: true, managerId: { not: null } },
    include: { manager: { select: { fullName: true } } },
    orderBy: { fullName: "asc" },
    take: 120,
  });
  const emps = emps0.sort((a, b) => {
    const av = a.managerId === managerUser?.employeeId ? 0 : 1;
    const bv = b.managerId === managerUser?.employeeId ? 0 : 1;
    return av - bv;
  });

  // Reasons that reference the level anchors (BRD §6.4b requires a framework-anchored reason).
  const reasons = [
    "Work matches the Working (L2) definition — independent on routine cases only, not yet Practitioner.",
    "Consistently handles non-routine cases with others — sits between Practitioner and Expert.",
    "Evidence supports a step above the manager's rating on recent delivery.",
  ];
  const created: string[] = [];
  let ri = 0;

  for (const e of emps) {
    if (created.length >= 3) break;
    const resp = await prisma.surveyResponse.findFirst({ where: { surveyId: survey.id, employeeId: e.id, raterType: "manager", status: "submitted" }, include: { ratings: true } });
    const skillRating = resp?.ratings.find((r) => r.itemType === "skill");
    if (!skillRating) continue;
    const skill = await prisma.skill.findUnique({ where: { id: skillRating.itemKey }, select: { name: true } });
    if (!skill) continue;

    const orig = skillRating.level;
    const managerName = e.manager?.fullName ?? "—";
    if (created.length < 2) {
      // Two attributed calibrations to a half-step (one down, one up), preserving the original.
      const val = created.length === 0 ? Math.min(4, Math.max(1, snapHalf(orig - 0.5))) : Math.min(4, Math.max(1, snapHalf(orig + 0.5)));
      if (val === orig) continue;
      const reason = reasons[ri++ % reasons.length];
      await prisma.ratingCalibration.create({ data: {
        organisationId: org.id, employeeId: e.id, employeeName: e.fullName, itemType: "skill", itemKey: skillRating.itemKey,
        itemName: skill.name, managerName, action: "calibrate", originalLevel: orig, calibratedLevel: val,
        reason, byUserId: dh.id, byName: dh.name,
      } });
      await prisma.activityLog.create({ data: { actorId: dh.id, actorName: dh.name, category: "Calibration", action: `Calibrated ${e.fullName}'s "${skill.name}" rating ${orig}→${val} (${managerName}'s) — ${reason}`, entityType: "RatingCalibration" } });
      created.push(`calibrate ${e.fullName}/${skill.name} ${orig}→${val}`);
    } else {
      // One send-back to a manager for revision.
      const comment = "Please re-check against the anchor evidence — the self-assessment differs notably.";
      await prisma.ratingCalibration.create({ data: {
        organisationId: org.id, employeeId: e.id, employeeName: e.fullName, itemType: "skill", itemKey: skillRating.itemKey,
        itemName: skill.name, managerName, action: "send_back", originalLevel: orig, calibratedLevel: null,
        reason: comment, byUserId: dh.id, byName: dh.name,
      } });
      await prisma.activityLog.create({ data: { actorId: dh.id, actorName: dh.name, category: "Calibration", action: `Sent ${e.fullName}'s "${skill.name}" rating back to ${managerName} to revise — ${comment}`, entityType: "RatingCalibration" } });
      created.push(`send_back ${e.fullName}/${skill.name}`);
    }
  }
  console.log(`✓ Seeded ${created.length} calibrations for ${dh.name} (${dept}): ${created.join("; ") || "none — no ratable items found"}.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
