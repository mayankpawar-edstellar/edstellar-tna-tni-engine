import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { computeRankedNeeds, computeNonTraining } from "@/lib/analysis/tna";
import { PageHeader } from "@/components/PageHeader";
import { ServicesClient, type ServicesData } from "@/components/services/ServicesClient";

const CATALOGUE = [
  { cat: "Consulting", items: [
    { nm: "Training Needs Analysis (TNA/TNI)", desc: "Structured diagnosis of capability gaps and prioritised programme demand — the engine you're using." },
    { nm: "Organisational Development (OD)", desc: "Structure, culture and capability interventions beyond training — where gaps are process, not skill." },
    { nm: "Learning Strategy & Design", desc: "Learning architecture, competency frameworks and blended programme design." },
    { nm: "Talent Assessments", desc: "Behavioural and technical assessments to add objective evidence to the capability picture." },
    { nm: "Competency Framework Design", desc: "Build or refresh the role→skill→level framework in your own taxonomy." },
  ]},
  { cat: "Corporate Training", items: [
    { nm: "Instructor-led & virtual training", desc: "Facilitated programmes across technical, leadership, compliance and digital domains." },
    { nm: "Blended / on-the-job learning", desc: "Coaching, mentoring and workplace application paired with formal training." },
    { nm: "Leadership development", desc: "First-time-manager to senior-leader pathways." },
    { nm: "Compliance & safety training", desc: "Regulated, certifiable programmes (process safety, quality, HSE)." },
  ]},
  { cat: "Platforms", items: [
    { nm: "Skills Intelligence Platform (SIP)", desc: "Enterprise skills data, dashboards and workforce analytics." },
    { nm: "Assessment & LMS tooling", desc: "Deliver assessments and push the training calendar to your LMS." },
  ]},
  { cat: "Solutions", items: [
    { nm: "Capability Transformation", desc: "End-to-end: diagnose → design → deliver → measure, as a managed programme." },
    { nm: "Invensis Learning — Certifications", desc: "Accredited professional certifications (PMP, ITIL, Six Sigma, and more)." },
  ]},
];

export async function ServicesView() {
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Edstellar Services" subtitle="Needs-to-offering bridge." /><div className="emptybox">No cycle.</div></>;

  const [ranked, nonTraining] = await Promise.all([computeRankedNeeds(org.id), computeNonTraining(org.id)]);
  const c1 = ranked.filter((r) => r.criticality === "C1");
  const skillCount = await prisma.skill.count({ where: { organisationId: org.id } });

  // Recommended-for-you: tie offerings to real findings.
  const recommended: { nm: string; reason: string }[] = [];
  if (c1.length) recommended.push({ nm: "Compliance & safety training", reason: `${c1.length} critical (C1) need${c1.length > 1 ? "s" : ""} — e.g. ${c1[0].name}` });
  if (nonTraining.length) recommended.push({ nm: "Organisational Development (OD)", reason: `${nonTraining.length} contradicted gap${nonTraining.length > 1 ? "s" : ""} routed to non-training (process/tooling cause)` });
  if (ranked.some((r) => /leader|coach|decision|communi/i.test(r.name))) recommended.push({ nm: "Leadership development", reason: "leadership/behavioural gaps in the ranked needs" });
  if (ranked.length) recommended.push({ nm: "Capability Transformation", reason: `${ranked.length} ranked needs — an end-to-end managed programme` });
  if (skillCount) recommended.push({ nm: "Competency Framework Design", reason: "an established framework to refresh next cycle" });

  const data: ServicesData = { catalogue: CATALOGUE, recommended, priorityProgrammes: ranked.slice(0, 5).map((r) => r.name) };
  return (
    <>
      <PageHeader title="Edstellar Services" subtitle="A needs-to-offering bridge: connects the cycle's identified needs to Edstellar's offerings. It is a bridge, not a marketplace — it does not transact." />
      <ServicesClient data={data} />
    </>
  );
}
