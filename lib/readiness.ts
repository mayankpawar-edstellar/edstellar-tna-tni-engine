// Pipeline readiness (prototype v2.0 "empty until built"): everything downstream of the framework
// stays blank until Setup → Data Import (2 required sources + optional competency framework) →
// Framework build is complete. Drives the locked/empty state and the sidebar stage dots.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";

export interface Readiness {
  setupDone: boolean;
  employeesDone: boolean;
  jdDone: boolean;
  cfDone: boolean; // competency framework — optional
  importDone: boolean; // the two required sources
  frameworkBuilt: boolean;
  frameworkLocked: boolean;
  surveyStatus: string | null; // draft | live | closed
}

export async function getReadiness(): Promise<Readiness> {
  const org = await getActiveOrg();
  if (!org) return { setupDone: false, employeesDone: false, jdDone: false, cfDone: false, importDone: false, frameworkBuilt: false, frameworkLocked: false, surveyStatus: null };
  const [batches, empCount, fv, skillCount, survey] = await Promise.all([
    prisma.importBatch.findMany({ where: { organisationId: org.id }, select: { source: true, status: true } }),
    prisma.employee.count({ where: { organisationId: org.id } }),
    prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } }),
    prisma.skill.count({ where: { organisationId: org.id, retired: false } }),
    prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" }, select: { status: true } }),
  ]);
  const applied = (s: string) => batches.some((b) => b.source === s && b.status === "applied");
  const employeesDone = applied("employeeMaster") || empCount > 0;
  const jdDone = applied("jd");
  const cfDone = applied("competencyFramework");
  const frameworkBuilt = !!fv && skillCount > 0;
  return {
    setupDone: org.setupComplete,
    employeesDone, jdDone, cfDone,
    importDone: employeesDone && jdDone,
    frameworkBuilt,
    frameworkLocked: fv?.status === "locked",
    surveyStatus: survey?.status ?? null,
  };
}

/** Views that stay empty until the framework has been built from the client's data. */
export const GATED_VIEWS = new Set([
  "dashboard", "analytics", "gaps", "tna", "survey", "fgd", "tni", "idp", "paths", "roadmap", "calendar", "consolidation",
  "me_survey", "me_gaps", "me_plan", "me_path", "mgr_home", "mgr_assess", "mgr_gaps", "mgr_plans", "mgr_paths",
  "dh_home", "dh_assess", "dh_calibration", "dh_gaps", "dh_plans", "dh_paths", "calibration",
]);
