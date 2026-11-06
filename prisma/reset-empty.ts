// Reset the system to a completely empty business database (BRD §10.1: "empty business DB —
// real Setup / Import / Framework flows create the data"). Keeps only the bootstrap login
// accounts (and clears their employee links). Everything else is deleted, so the client's
// own uploaded file is the sole source of data. Idempotent; safe to re-run.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // HARD GUARD: this permanently deletes ALL business data. It must never run by accident or
  // against a database someone is using. Require an explicit, deliberate confirmation.
  if (process.env.CONFIRM_RESET !== "ERASE-ALL-DATA") {
    const orgs = await prisma.organisation.count().catch(() => 0);
    const emps = await prisma.employee.count().catch(() => 0);
    console.error("REFUSING TO RESET. This permanently deletes ALL business data and cannot be undone.");
    console.error(`  Current data: ${orgs} organisation(s), ${emps} employee(s).`);
    console.error("  To proceed, re-run with:  CONFIRM_RESET=ERASE-ALL-DATA npm run db:reset-empty");
    process.exitCode = 1;
    return;
  }
  console.log("Reset: emptying the business database (keeping login accounts)…");
  // Order respects FKs (children before parents). Cascades cover most, but delete explicitly.
  await prisma.ratingCalibration.deleteMany({});
  await prisma.rating.deleteMany({});
  await prisma.surveyResponse.deleteMany({});
  await prisma.devRequest.deleteMany({});
  await prisma.survey.deleteMany({});
  await prisma.learningStep.deleteMany({});
  await prisma.learningPath.deleteMany({});
  await prisma.calendarEvent.deleteMany({});
  await prisma.calendarPlan.deleteMany({});
  await prisma.tniProgramme.deleteMany({});
  await prisma.nonTrainingIntervention.deleteMany({});
  await prisma.tnaReport.deleteMany({});
  await prisma.theme.deleteMany({});
  await prisma.observation.deleteMany({});
  await prisma.fGParticipant.deleteMany({});
  await prisma.focusGroup.deleteMany({});
  await prisma.roleSkill.deleteMany({});
  await prisma.roleCompetency.deleteMany({});
  await prisma.competencyStatement.deleteMany({});
  await prisma.skill.deleteMany({});
  await prisma.competency.deleteMany({});
  await prisma.role.deleteMany({});
  await prisma.domain.deleteMany({});
  await prisma.flagQueueItem.deleteMany({});
  await prisma.frameworkVersion.deleteMany({});
  await prisma.importBatch.deleteMany({});
  await prisma.customFieldDef.deleteMany({});
  await prisma.jobLevelBand.deleteMany({});
  await prisma.budget.deleteMany({});
  // Employees must be unlinked from users before deletion (User.employeeId FK).
  await prisma.user.updateMany({ data: { employeeId: null } });
  await prisma.employee.deleteMany({});
  await prisma.organisation.deleteMany({});
  await prisma.activityLog.deleteMany({});
  await prisma.notification.deleteMany({});
  await prisma.job.deleteMany({});
  // Standalone tables (no FK to Organisation, so nothing cascades to them).
  await prisma.frameworkAmendment.deleteMany({});
  await prisma.roadmapPlan.deleteMany({});
  await prisma.tniRequestItem.deleteMany({});
  await prisma.idpItem.deleteMany({});
  await prisma.permissionOverride.deleteMany({});
  await prisma.serviceRequest.deleteMany({});

  const users = await prisma.user.count();
  const orgs = await prisma.organisation.count();
  console.log(`Reset: complete. ${users} login account(s) kept · ${orgs} organisation(s) · business DB empty.`);
  console.log("The system is now empty — upload an employee file via Data Import (after Organisation Setup) to populate it.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
