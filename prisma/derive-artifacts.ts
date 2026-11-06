// Derive TNI programme demand items and a locked training calendar from the imported data —
// self-contained (no server-only imports) so it runs during provisioning/build. Mirrors the
// app's gap engine (BRD §2.4): aggregate priority = gap × criticality × headcount.
import { defaultIntervention } from "../lib/rules";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const CRIT_WEIGHT: Record<string, number> = { C1: 4, C2: 3, C3: 2, C4: 1 };

async function main() {
  const org = await prisma.organisation.findFirst({ orderBy: { createdAt: "desc" } });
  if (!org) { console.error("No organisation."); return; }

  // Framework: role → items with required level + criticality.
  const roles = await prisma.role.findMany({ where: { organisationId: org.id }, include: { roleSkills: { include: { skill: true } }, roleCompetencies: { include: { competency: true } } } });
  const roleInst = new Map<string, { skills: { key: string; name: string; req: number; crit: string; domain: string | null }[]; comps: { key: string; name: string; req: number }[] }>();
  const domById = new Map((await prisma.domain.findMany({ where: { organisationId: org.id } })).map((d) => [d.id, d.name]));
  for (const r of roles) {
    roleInst.set(r.title.toLowerCase(), {
      skills: r.roleSkills.filter((rs) => !rs.skill.retired).map((rs) => ({ key: rs.skill.id, name: rs.skill.name, req: rs.requiredLevel, crit: rs.skill.criticality ?? "C2", domain: rs.skill.domainId ? domById.get(rs.skill.domainId) ?? null : null })),
      comps: r.roleCompetencies.filter((rc) => !rc.competency.retired).map((rc) => ({ key: rc.competency.id, name: rc.competency.name, req: rc.requiredLevel })),
    });
  }

  // Ratings per employee.
  const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
  if (!survey) { console.error("No survey."); return; }
  const responses = await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, status: "submitted" }, include: { ratings: true } });
  const rat = new Map<string, { self: Map<string, number>; mgr: Map<string, number> }>();
  for (const r of responses) {
    const m = rat.get(r.employeeId) || { self: new Map(), mgr: new Map() };
    r.ratings.forEach((x) => (r.raterType === "self" ? m.self : m.mgr).set(`${x.itemType}:${x.itemKey}`, x.level));
    rat.set(r.employeeId, m);
  }
  const employees = await prisma.employee.findMany({ where: { organisationId: org.id, active: true } });

  // Aggregate gap per item.
  interface Agg { name: string; type: string; crit: string; domain: string | null; reqs: number[]; curs: number[]; withGap: number; depts: Set<string> }
  const agg = new Map<string, Agg>();
  for (const e of employees) {
    const inst = roleInst.get((e.jobRole ?? "").toLowerCase());
    const rr = rat.get(e.id);
    if (!inst || !rr) continue;
    const items = [...inst.skills.map((s) => ({ ...s, type: "skill" as const })), ...inst.comps.map((c) => ({ ...c, type: "competency" as const, crit: "C2", domain: null as string | null }))];
    for (const it of items) {
      const cur = rr.mgr.get(`${it.type}:${it.key}`) ?? rr.self.get(`${it.type}:${it.key}`);
      if (cur == null) continue;
      const gap = Math.max(0, it.req - cur);
      const k = `${it.type}:${it.key}`;
      const a = agg.get(k) || { name: it.name, type: it.type, crit: it.crit, domain: it.domain, reqs: [], curs: [], withGap: 0, depts: new Set<string>() };
      a.reqs.push(it.req); a.curs.push(cur); if (gap > 0) { a.withGap++; a.depts.add(e.department ?? "—"); } agg.set(k, a);
    }
  }

  // Contradicted items are routed out of training.
  const contradicted = new Set((await prisma.theme.findMany({ where: { organisationId: org.id, status: "confirmed", surveyRelation: "Contradicts", linkedItemKey: { not: null } } })).map((t) => t.linkedItemKey as string));

  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const ranked = [...agg.entries()]
    .map(([k, a]) => ({ key: k.split(":")[1], type: a.type, name: a.name, crit: a.crit, domain: a.domain, gap: Math.max(0, avg(a.reqs) - avg(a.curs)), req: avg(a.reqs), headcount: a.withGap, depts: [...a.depts] }))
    .filter((x) => x.gap > 0 && x.headcount > 0 && !contradicted.has(x.key))
    .map((x) => ({ ...x, score: x.gap * (CRIT_WEIGHT[x.crit] ?? 2) * x.headcount }))
    .sort((a, b) => b.score - a.score);

  // Same default intervention rule as the live engine (BRD §6.9, lib/rules).
  const intervention = (x: (typeof ranked)[number]) => defaultIntervention(x.type === "competency" ? "competency" : "skill", Math.round(x.req));

  await prisma.tniProgramme.deleteMany({ where: { organisationId: org.id } });
  for (const x of ranked) {
    await prisma.tniProgramme.create({ data: { organisationId: org.id, name: x.name, itemType: x.type, itemKey: x.key, domain: x.domain, targetLevel: Math.round(x.req), criticality: x.crit, headcount: x.headcount, priority: Math.round(x.score * 10) / 10, interventionType: intervention(x), audienceJson: JSON.stringify(x.depts) } });
  }

  // Calendar: schedule across ~11 months, then lock.
  await prisma.calendarEvent.deleteMany({ where: { organisationId: org.id } });
  await prisma.calendarPlan.deleteMany({ where: { organisationId: org.id } });
  const plan = await prisma.calendarPlan.create({ data: { organisationId: org.id, status: "locked", constraintsDone: true, blackoutsJson: "[]", lockedByName: "HR Head · HR Head", lockedAt: new Date(), version: "v1.0" } });
  const start = org.cycleStart ?? new Date(new Date().getFullYear() + 1, 0, 6);
  const delivery = (iv: string) => /coach/i.test(iv) ? "coaching" : /on-the-job|mentor/i.test(iv) ? "blended" : "ILT";
  for (let i = 0; i < ranked.length; i++) {
    const x = ranked[i];
    const s = new Date(start); s.setDate(s.getDate() + Math.round((i / Math.max(1, ranked.length)) * 330) + 7);
    const e = new Date(s); e.setDate(e.getDate() + Math.min(10, Math.max(2, Math.ceil(x.headcount / 30) + 2)));
    await prisma.calendarEvent.create({ data: { organisationId: org.id, calendarPlanId: plan.id, name: x.name, cohort: x.depts[0] ?? "All", department: x.depts[0] ?? null, headcount: x.headcount, deliveryMode: delivery(intervention(x)), startDate: s, endDate: e, criticality: x.crit, priority: Math.round(x.score * 10) / 10, status: "Scheduled" } });
  }

  console.log(`✓ Derived ${ranked.length} TNI programmes and a locked ${ranked.length}-session calendar.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
