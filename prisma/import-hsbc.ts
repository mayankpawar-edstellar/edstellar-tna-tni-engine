// Import the HSBC_Bank_Employee_Master workbook (converted to JSON) into the engine, replacing
// the demo data. Populates org, framework (locked), employees, and a closed survey with real
// self + manager skill ratings and competency ratings.
//
// Usage: tsx prisma/import-hsbc.ts <path-to-hsbc.json>
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "fs";

const prisma = new PrismaClient();

type Row = Record<string, string>;
interface Data {
  employees: Row[]; skillsMaster: Row[]; roleSkills: Row[]; employeeSkills: Row[];
  competencyMaster: Row[]; roleCompetency: Row[]; employeeCompetencies: Row[];
}

// Regenerate hsbc.json from the source workbook with:
//   python3 prisma/data/xlsx2json.py "<path-to>/HSBC_Bank_Employee_Master.xlsx" prisma/data/hsbc.json
const jsonPath = process.argv[2] || "prisma/data/hsbc.json";
const D: Data = JSON.parse(readFileSync(jsonPath, "utf8"));

const num = (v: string, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
// The HSBC source is on a 1–5 scale; the BRD proficiency scale is 1–4 (Awareness, Working,
// Practitioner, Expert). Cap onto 1–4 — the source's fifth level lands on Expert — so required
// levels and ratings stay coherent on one scale (BRD §6.4a). Individual ratings are whole here;
// half-steps enter through calibration and manual/self entry.
const clampLvl = (v: string) => Math.max(1, Math.min(4, Math.round(num(v, 3))));

function critOf(isCritical: string, impact: string, futureRel: string): string {
  const y = (isCritical || "").trim().toUpperCase().startsWith("Y");
  const high = /high/i.test(impact || "");
  const fr = num(futureRel);
  if (y && high) return "C1";
  if (y || (high && fr >= 5)) return "C2";
  if (high || fr >= 4) return "C3";
  return "C4";
}

async function wipe() {
  // Order matters (FKs). Clear all business data; keep User rows but unlink employees first.
  await prisma.user.updateMany({ data: { employeeId: null } });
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
  await prisma.employee.deleteMany({});
  await prisma.organisation.deleteMany({});
  await prisma.activityLog.deleteMany({});
  await prisma.notification.deleteMany({});
}

async function main() {
  // HARD GUARD: loading the HSBC demo wipes ALL existing data first. Never let that happen by
  // accident or against real client data. Require an explicit confirmation.
  if (process.env.CONFIRM_RESET !== "ERASE-ALL-DATA") {
    const orgs = await prisma.organisation.count().catch(() => 0);
    const emps = await prisma.employee.count().catch(() => 0);
    console.error("REFUSING to load the HSBC demo: it deletes ALL existing data first and cannot be undone.");
    console.error(`  Current data: ${orgs} organisation(s), ${emps} employee(s).`);
    console.error("  To proceed, re-run with:  CONFIRM_RESET=ERASE-ALL-DATA npm run db:import-hsbc");
    process.exitCode = 1;
    return;
  }
  console.log("Wiping demo data…");
  await wipe();

  // --- Organisation ---
  console.log("Creating organisation…");
  const org = await prisma.organisation.create({
    data: {
      name: "HSBC Bank", industry: "Banking & Financial Services", sector: "Banking & Financial Services",
      structureType: "Multi-site", operatingModel: "Multi-site", hierarchyShape: "Tall", hasBusinessUnits: true,
      sizeBand: "20,000+", headcount: D.employees.length, region: "India", currency: "GBP",
      sponsor: "Group CHRO", programmeOwner: "HSBC Group Learning & Talent", primaryContact: "HR Business Partner",
      cycleName: "FY27 Skills Review", vision: "A future-ready workforce across Technology, Risk and Operations.",
      goals: "1) Close critical capability gaps. 2) Strengthen risk & conduct capability. 3) Build the leadership bench.",
      priorities: "Cloud & data upskilling; risk and regulatory depth; leadership pipeline.",
      standardsJson: JSON.stringify(["Basel III", "AML / KYC", "GDPR", "ISO 27001", "PRA/FCA"]),
      frameworkVersion: "v1", status: "active", setupComplete: true,
    },
  });

  // Level bands (GCB 7 junior → GCB 3 senior).
  const levels = ["GCB 7", "GCB 6", "GCB 5", "GCB 4", "GCB 3"];
  await prisma.jobLevelBand.createMany({ data: levels.map((code, i) => ({ organisationId: org.id, code, name: code, rank: i })) });

  // --- Domains (from skill categories) ---
  console.log("Framework: domains, skills, competencies, roles…");
  const domainNames = [...new Set(D.skillsMaster.map((s) => s["Skill Category"]).filter(Boolean))];
  const domainId = new Map<string, string>();
  for (let i = 0; i < domainNames.length; i++) {
    const dm = await prisma.domain.create({ data: { organisationId: org.id, name: domainNames[i], rank: i } });
    domainId.set(domainNames[i], dm.id);
  }

  // Required level per skill = max across role-skill rows (for typicalRequired).
  const skillReqMax = new Map<string, number>();
  D.roleSkills.forEach((r) => { const id = r["Skill ID"]; const lv = clampLvl(r["Required Proficiency Level"]); skillReqMax.set(id, Math.max(skillReqMax.get(id) ?? 0, lv)); });

  const skillIdByCode = new Map<string, string>(); // Skill ID (SK001) → db id
  const skillCodeByName = new Map<string, string>();
  for (const s of D.skillsMaster) {
    const dbId = (await prisma.skill.create({
      data: {
        organisationId: org.id, name: s["Skill Name"], domainId: domainId.get(s["Skill Category"]) ?? null,
        criticality: critOf(s["Is Critical Skill (Y/N)"], s["Business Impact"], s["Future Relevance (1-5)"]),
        typicalRequired: skillReqMax.get(s["Skill ID"]) ?? 3, sourceRoles: 0, manuallyAdded: false,
      },
    })).id;
    skillIdByCode.set(s["Skill ID"], dbId);
    skillCodeByName.set(s["Skill Name"], dbId);
  }

  // Competencies + one statement (the definition).
  const compReqMax = new Map<string, number>();
  D.roleCompetency.forEach((r) => { const id = r["Competency ID"]; const lv = clampLvl(r["Required Proficiency Level"]); compReqMax.set(id, Math.max(compReqMax.get(id) ?? 0, lv)); });
  const compIdByCode = new Map<string, string>();
  for (const c of D.competencyMaster) {
    const comp = await prisma.competency.create({
      data: {
        organisationId: org.id, name: c["Competency Name"], category: c["Competency Category"],
        definition: c["Definition"] || null, criticality: /y/i.test(c["Is Critical Capability"] || "") ? "C1" : "C2",
        requiredLevel: compReqMax.get(c["Competency ID"]) ?? 3, manuallyAdded: false,
      },
    });
    compIdByCode.set(c["Competency ID"], comp.id);
    if (c["Definition"]) await prisma.competencyStatement.create({ data: { competencyId: comp.id, order: 0, text: c["Definition"] } });
  }

  // Roles (from distinct roles in roleSkills + roleCompetency, plus any employee roles).
  const roleFamily = new Map<string, string>();
  [...D.roleSkills, ...D.roleCompetency].forEach((r) => { if (r["Job Role"]) roleFamily.set(r["Job Role"], r["Job Family"] || ""); });
  D.employees.forEach((e) => { if (e["Job Role"] && !roleFamily.has(e["Job Role"])) roleFamily.set(e["Job Role"], e["Job Family"] || ""); });
  const roleIdByTitle = new Map<string, string>();
  for (const [title, family] of roleFamily) {
    const r = await prisma.role.create({ data: { organisationId: org.id, title, type: family || null } });
    roleIdByTitle.set(title, r.id);
  }

  // RoleSkill + RoleCompetency (dedupe by pair).
  const seenRS = new Set<string>();
  for (const r of D.roleSkills) {
    const roleId = roleIdByTitle.get(r["Job Role"]); const skillId = skillIdByCode.get(r["Skill ID"]);
    if (!roleId || !skillId) continue;
    const k = roleId + "|" + skillId; if (seenRS.has(k)) continue; seenRS.add(k);
    await prisma.roleSkill.create({ data: { roleId, skillId, requiredLevel: clampLvl(r["Required Proficiency Level"]) } });
  }
  const seenRC = new Set<string>();
  for (const r of D.roleCompetency) {
    const roleId = roleIdByTitle.get(r["Job Role"]); const compId = compIdByCode.get(r["Competency ID"]);
    if (!roleId || !compId) continue;
    const k = roleId + "|" + compId; if (seenRC.has(k)) continue; seenRC.add(k);
    await prisma.roleCompetency.create({ data: { roleId, competencyId: compId, requiredLevel: clampLvl(r["Required Proficiency Level"]) } });
  }

  // sourceRoles count per skill.
  for (const [code, dbId] of skillIdByCode) {
    const n = D.roleSkills.filter((r) => r["Skill ID"] === code).length;
    await prisma.skill.update({ where: { id: dbId }, data: { sourceRoles: n } });
  }

  // Lock framework v1.
  await prisma.frameworkVersion.create({ data: { organisationId: org.id, version: "v1", status: "locked", current: true, lockedByName: "HSBC Group Learning & Talent · HR Head", lockedAt: new Date(), note: "HSBC Capability Framework v4.2 ingest" } });

  // --- Employees ---
  console.log("Employees…");
  const emailSeen = new Map<string, number>();
  const empIdByCode = new Map<string, string>(); // HSBC0001 → db id
  for (const e of D.employees) {
    const nameParts = (e["Employee Name"] || "").trim().split(/\s+/);
    let base = nameParts.join(".").toLowerCase().replace(/[^a-z.]/g, "");
    const n = (emailSeen.get(base) ?? 0) + 1; emailSeen.set(base, n);
    const email = `${base}${n > 1 ? n : ""}@hsbc.com`;
    const emp = await prisma.employee.create({
      data: {
        organisationId: org.id, employeeCode: e["Employee ID"], fullName: e["Employee Name"], workEmail: email,
        department: e["Department"] || "—", businessUnit: e["Business Unit"] || null, jobRole: e["Job Role"] || "—",
        jobLevel: e["Level"] || "—", consent: true, employmentType: e["Employment Type"] || null, location: e["Location"] || null,
      },
    });
    empIdByCode.set(e["Employee ID"], emp.id);
  }
  // Link managers (second pass).
  for (const e of D.employees) {
    const mgr = empIdByCode.get(e["Manager ID"]); const self = empIdByCode.get(e["Employee ID"]);
    if (mgr && self && mgr !== self) await prisma.employee.update({ where: { id: self }, data: { managerId: mgr } });
  }

  // Import batches (all applied).
  for (const source of ["employeeMaster", "jd", "competencyFramework"]) {
    await prisma.importBatch.create({ data: { organisationId: org.id, source, status: "applied", method: "Excel" } });
  }

  // --- Survey + ratings ---
  console.log("Survey responses + ratings…");
  const survey = await prisma.survey.create({ data: { organisationId: org.id, frameworkVersion: "v1", status: "closed", opensAt: new Date(), closesAt: new Date() } });

  // Create self + manager response per employee, keep ids.
  const selfResp = new Map<string, string>(); const mgrResp = new Map<string, string>();
  for (const [, empId] of empIdByCode) {
    const s = await prisma.surveyResponse.create({ data: { surveyId: survey.id, employeeId: empId, raterType: "self", status: "submitted", submittedAt: new Date() } });
    const m = await prisma.surveyResponse.create({ data: { surveyId: survey.id, employeeId: empId, raterType: "manager", status: "submitted", submittedAt: new Date() } });
    selfResp.set(empId, s.id); mgrResp.set(empId, m.id);
  }

  // Skill ratings: self → self response, manager → manager response.
  const selfRatings: { responseId: string; itemType: string; itemKey: string; level: number }[] = [];
  const mgrRatings: { responseId: string; itemType: string; itemKey: string; level: number }[] = [];
  const seenSelf = new Set<string>(); const seenMgr = new Set<string>();
  for (const r of D.employeeSkills) {
    const empId = empIdByCode.get(r["Employee ID"]); const skillId = skillIdByCode.get(r["Skill ID"]);
    if (!empId || !skillId) continue;
    const sr = selfResp.get(empId)!; const mr = mgrResp.get(empId)!;
    if (r["Self Rating"] !== "" && !seenSelf.has(sr + skillId)) { seenSelf.add(sr + skillId); selfRatings.push({ responseId: sr, itemType: "skill", itemKey: skillId, level: clampLvl(r["Self Rating"]) }); }
    if (r["Manager Rating"] !== "" && !seenMgr.has(mr + skillId)) { seenMgr.add(mr + skillId); mgrRatings.push({ responseId: mr, itemType: "skill", itemKey: skillId, level: clampLvl(r["Manager Rating"]) }); }
  }
  // Competency ratings (single value) → manager response (anchors the gap).
  for (const r of D.employeeCompetencies) {
    const empId = empIdByCode.get(r["Employee ID"]); const compId = compIdByCode.get(r["Competency ID"]);
    if (!empId || !compId) continue;
    const mr = mgrResp.get(empId)!; const key = mr + "c" + compId;
    if (!seenMgr.has(key)) { seenMgr.add(key); mgrRatings.push({ responseId: mr, itemType: "competency", itemKey: compId, level: clampLvl(r["Proficiency Level"]) }); }
  }
  console.log(`  ${selfRatings.length} self + ${mgrRatings.length} manager ratings`);
  // Batch insert.
  const chunk = 2000;
  for (let i = 0; i < selfRatings.length; i += chunk) await prisma.rating.createMany({ data: selfRatings.slice(i, i + chunk) });
  for (let i = 0; i < mgrRatings.length; i += chunk) await prisma.rating.createMany({ data: mgrRatings.slice(i, i + chunk) });

  // --- Link demo login accounts to HSBC employees (for portal testing) ---
  const anyEmp = D.employees[0];
  const anyMgrEmp = D.employees.find((e) => D.employees.some((x) => x["Manager ID"] === e["Employee ID"]));
  const linkEmp = empIdByCode.get(anyEmp["Employee ID"]);
  const linkMgr = anyMgrEmp ? empIdByCode.get(anyMgrEmp["Employee ID"]) : undefined;
  if (linkEmp) await prisma.user.updateMany({ where: { email: "employee@edstellar.local" }, data: { employeeId: linkEmp } });
  if (linkMgr) await prisma.user.updateMany({ where: { email: "manager@edstellar.local" }, data: { employeeId: linkMgr } });

  // Department Head (v1.9): link to a senior person in the manager's department so the DH
  // oversees real managers-with-reports and the calibration queue has content.
  const managersWithReports = new Set(D.employees.map((x) => x["Manager ID"]).filter(Boolean));
  const mgrDept = anyMgrEmp?.["Department"];
  let dhEmp: (typeof D.employees)[number] | undefined;
  if (mgrDept) {
    const bossId = anyMgrEmp!["Manager ID"];
    const boss = bossId ? D.employees.find((e) => e["Employee ID"] === bossId) : undefined;
    if (boss && boss["Department"] === mgrDept) dhEmp = boss;
    if (!dhEmp) dhEmp = D.employees.find((e) => e["Department"] === mgrDept && e["Employee ID"] !== anyMgrEmp!["Employee ID"] && managersWithReports.has(e["Employee ID"]));
    if (!dhEmp) dhEmp = D.employees.find((e) => e["Department"] === mgrDept && e["Employee ID"] !== anyMgrEmp!["Employee ID"]);
  }
  const linkDh = dhEmp ? empIdByCode.get(dhEmp["Employee ID"]) : undefined;
  if (linkDh) await prisma.user.updateMany({ where: { email: "depthead@edstellar.local" }, data: { employeeId: linkDh } });

  console.log(`\n✓ HSBC import complete: ${D.employees.length} employees, ${D.skillsMaster.length} skills, ${D.competencyMaster.length} competencies, ${roleIdByTitle.size} roles.`);
  console.log(`  Framework v1 locked · survey closed with ${selfRatings.length + mgrRatings.length} ratings.`);
  console.log(`  employee@edstellar.local → ${anyEmp["Employee Name"]}; manager@edstellar.local → ${anyMgrEmp?.["Employee Name"] ?? "—"}; depthead@edstellar.local → ${dhEmp?.["Employee Name"] ?? "—"} (${mgrDept ?? "—"})`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
