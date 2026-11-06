// Seed realistic HSBC focus-group data: mixed cross-functional groups, a client-selected ~10%
// participant sample, and structured observations designed to triangulate against the survey
// (corroborate / contradict / extend). Run: tsx prisma/seed-fgd-hsbc.ts   Then synthesise themes.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Observations tied to real HSBC skills/competencies. Root cause drives the eventual triangulation:
// Skill/knowledge → corroborate; Tooling/Process → contradict; net-new → extend.
const OBS: { item: string; direction: string; rootCause: string; severity: string; note: string }[] = [
  { item: "Application Security & Secure Coding", direction: "Gap", rootCause: "Skill or knowledge", severity: "High", note: "Threat modelling is skipped under release pressure and few engineers hold secure-coding certification." },
  { item: "Application Security & Secure Coding", direction: "Gap", rootCause: "Skill or knowledge", severity: "High", note: "Security findings recur across releases because teams learn secure patterns on the job, unsystematically." },
  { item: "Kubernetes & Containerisation", direction: "Gap", rootCause: "Skill or knowledge", severity: "High", note: "Only a handful of engineers can debug cluster issues, so rollouts queue behind them." },
  { item: "Basel III / IV Capital Reporting", direction: "Gap", rootCause: "Skill or knowledge", severity: "Medium", note: "New analysts lack depth on capital calculations; the team leans on two SMEs." },
  { item: "Payments & ISO 20022 Standards", direction: "Gap", rootCause: "Skill or knowledge", severity: "High", note: "The ISO 20022 migration exposed thin working knowledge of the new message standards." },
  { item: "KYC & Client Due Diligence", direction: "Gap", rootCause: "Skill or knowledge", severity: "Medium", note: "Enhanced due-diligence cases take too long because analysts are unsure of the escalation criteria." },
  // Contradicts — tooling
  { item: "Site Reliability Engineering", direction: "Gap", rootCause: "Tooling", severity: "Medium", note: "Observability data can't be extracted from the legacy monitoring stack — a tooling limitation, not a skills gap." },
  { item: "CI/CD Pipeline Engineering", direction: "Gap", rootCause: "Tooling", severity: "Medium", note: "Pipeline failures trace back to the ageing CI server, not to engineer capability." },
  // Contradicts — process
  { item: "Communication & Influencing", direction: "Gap", rootCause: "Process", severity: "Medium", note: "What reads as a communication gap is really unclear escalation paths and no standard handover — a process issue." },
  { item: "Operational Risk & Controls Testing", direction: "Gap", rootCause: "Process", severity: "Medium", note: "Controls-testing delays are approval bottlenecks, not a shortfall in tester skill." },
  // Extends — net-new
  { item: "net-new", direction: "Emerging need", rootCause: "Skill or knowledge", severity: "Medium", note: "Regulatory AI-model governance and prompt-safety review are now expected on projects but sit in no current role." },
  { item: "net-new", direction: "Emerging need", rootCause: "Skill or knowledge", severity: "Medium", note: "Quantum-safe cryptography readiness is being asked of security teams with no training pathway yet." },
  // Strengths / corroborate a couple more
  { item: "Threat Detection & SIEM Operations", direction: "Gap", rootCause: "Skill or knowledge", severity: "High", note: "Alert triage relies on a few senior analysts; juniors need structured SIEM upskilling." },
  { item: "Adaptability & Resilience", direction: "Gap", rootCause: "Leadership or culture", severity: "Medium", note: "Constant re-prioritisation is wearing teams down; resilience support and clearer sequencing needed." },
];

async function resolveItem(organisationId: string, name: string) {
  if (name === "net-new") return { type: "net-new", key: null as string | null };
  const s = await prisma.skill.findFirst({ where: { organisationId, name } });
  if (s) return { type: "skill", key: s.id };
  const c = await prisma.competency.findFirst({ where: { organisationId, name } });
  if (c) return { type: "competency", key: c.id };
  return { type: "net-new", key: null };
}

async function main() {
  const org = await prisma.organisation.findFirst({ orderBy: { createdAt: "desc" } });
  if (!org) { console.error("No organisation."); return; }

  // Clean slate for the qualitative channel.
  await prisma.theme.deleteMany({ where: { organisationId: org.id } });
  await prisma.observation.deleteMany({ where: { organisationId: org.id } });
  await prisma.fGParticipant.deleteMany({ where: { OR: [{ organisationId: org.id }, { focusGroup: { organisationId: org.id } }] } });
  await prisma.focusGroup.deleteMany({ where: { organisationId: org.id } });

  // Mixed cross-functional groups.
  const facils = ["L. Fernandes (L&D)", "P. Okafor (L&D)", "R. Mehta (L&D)"];
  const groups = [];
  for (let i = 0; i < 6; i++) {
    // Scheduled (date + time + location) and invited, then run — the v2.0 group lifecycle.
    const date = new Date(Date.UTC(2027, 0, 12 + Math.floor(i / 2)));
    groups.push(await prisma.focusGroup.create({ data: { organisationId: org.id, name: `Group ${i + 1}`, facilitatorName: facils[i % facils.length], coFacilitatorName: i % 2 ? facils[(i + 1) % facils.length] : null, location: `Site ${String.fromCharCode(65 + (i % 3))} · Meeting Room ${i + 1}`, scheduledAt: date, scheduledTime: i % 2 ? "14:00" : "10:00", invitedAt: new Date(), status: "Done" } }));
  }

  // Client-selected ~10% sample, spread across departments, round-robin into groups.
  const employees = await prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { id: true, fullName: true, department: true, jobRole: true, jobLevel: true } });
  const byDept = new Map<string, typeof employees>();
  employees.forEach((e) => { const d = e.department ?? "—"; const a = byDept.get(d) || []; a.push(e); byDept.set(d, a); });
  const sampleSize = Math.max(8, Math.round(employees.length * 0.1));
  const sample: typeof employees = [];
  let more = true;
  while (sample.length < sampleSize && more) { more = false; for (const arr of byDept.values()) { if (arr.length) { sample.push(arr.shift()!); more = true; if (sample.length >= sampleSize) break; } } }
  for (let i = 0; i < sample.length; i++) {
    const e = sample[i]; const g = groups[i % groups.length];
    await prisma.fGParticipant.create({ data: { organisationId: org.id, focusGroupId: g.id, employeeId: e.id, name: e.fullName, department: e.department, jobLevel: e.jobLevel, role: e.jobRole } });
  }
  await prisma.organisation.update({ where: { id: org.id }, data: { fgdParticipantFile: "HSBC_FGD_Participants.xlsx", fgdGroupsSavedAt: new Date() } });

  // Observations, spread across groups.
  for (let i = 0; i < OBS.length; i++) {
    const o = OBS[i]; const g = groups[i % groups.length];
    const { type, key } = await resolveItem(org.id, o.item);
    await prisma.observation.create({ data: { organisationId: org.id, focusGroupId: g.id, linkedItemName: o.item, linkedItemType: type, linkedItemKey: key, direction: o.direction, rootCause: o.rootCause, severity: o.severity, note: o.note, source: "manual" } });
  }

  // Synthesise confirmed themes deterministically (one per distinct item) so triangulation flows
  // without an AI call. Direction: tooling/process → Contradicts; net-new → Extends; else Corroborates.
  const byItem = new Map<string, typeof OBS>();
  OBS.forEach((o) => { const a = byItem.get(o.item) || []; a.push(o); byItem.set(o.item, a); });
  let themeN = 0;
  for (const [item, obs] of byItem) {
    const { type, key } = await resolveItem(org.id, item);
    const rel = type === "net-new" ? "Extends" : /tool|process/i.test(obs[0].rootCause) ? "Contradicts" : "Corroborates";
    await prisma.theme.create({
      data: {
        organisationId: org.id, focusGroupId: groups[themeN % groups.length].id,
        name: item === "net-new" ? obs[0].note.split(/[.—]/)[0].trim() : `${item} — focus-group finding`,
        linkedItemType: type, linkedItemKey: key, linkedItemName: item, direction: obs[0].direction,
        severity: obs[0].severity, rootCause: obs[0].rootCause, evidenceJson: JSON.stringify(obs.map((o) => o.note)),
        surveyRelation: rel, status: "confirmed",
      },
    });
    themeN++;
  }

  console.log(`✓ Seeded ${groups.length} groups, ${sample.length} participants, ${OBS.length} observations, ${themeN} confirmed themes for ${org.name}.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
