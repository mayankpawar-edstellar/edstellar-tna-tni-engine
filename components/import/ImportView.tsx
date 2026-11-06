import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";
import { ImportHub, type BatchStatus, type SourceSummary } from "@/components/import/ImportHub";
import { loadImportContext, importReadiness } from "@/lib/sanitise/context";

const parse = (j: string | null): Record<string, unknown> => { try { return j ? JSON.parse(j) : {}; } catch { return {}; } };

export async function ImportView() {
  const org = await getActiveOrg();

  if (!org || !org.setupComplete) {
    return (
      <>
        <PageHeader title="Data Import" subtitle="The single place all client data comes in." />
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>Complete organisation setup first</div>
          <div>Data Import unlocks once the organisation is set up — its fields and job-level bands define how imported data is mapped and validated.</div>
          <Link href="/setup" className="btn" style={{ marginTop: 10, textDecoration: "none" }}>
            <Icon name="building" size={15} style={{ verticalAlign: -3, marginRight: 6 }} /> Go to Organisation Setup
          </Link>
        </div>
      </>
    );
  }

  const ctx = await loadImportContext(org);
  const readiness = await importReadiness(org, ctx);
  const batches = await prisma.importBatch.findMany({ where: { organisationId: org.id } });
  const empCount = await prisma.employee.count({ where: { organisationId: org.id, active: true } });
  const flagged = await prisma.employee.count({ where: { organisationId: org.id, active: true, issuesJson: { not: null } } });
  const excluded = await prisma.employee.count({ where: { organisationId: org.id, active: true, excludedFromAssessment: true } });
  const skillCount = await prisma.skill.count({ where: { organisationId: org.id, retired: false } });
  const batch = (source: string) => batches.find((b) => b.source === source);
  const statusOf = (source: string): BatchStatus => (batch(source)?.status as BatchStatus) || "not_started";

  // Count summaries (§6.1 hub cards): employees imported / roles parsed / competencies parsed.
  const summaryOf = (source: string): SourceSummary => {
    const b = batch(source);
    const st = parse(b?.statsJson ?? null);
    const text = typeof st.summary === "string" ? st.summary : "";
    if (source === "jd") {
      const roles = text.match(/(\d+)\s+roles?\s+parsed/i)?.[1];
      return { count: roles ? `${roles} roles parsed` : text || null, fileName: b?.fileName ?? null, updatedAt: b?.updatedAt.toISOString() ?? null };
    }
    const comps = text.match(/(\d+)\s+competenc(?:y|ies)\s+parsed/i)?.[1];
    return { count: comps ? `${comps} competencies parsed` : text || null, fileName: b?.fileName ?? null, updatedAt: b?.updatedAt.toISOString() ?? null };
  };
  const empBatch = batch("employeeMaster");
  const empStats = parse(empBatch?.statsJson ?? null);

  return (
    <ImportHub
      employeeStatus={statusOf("employeeMaster")}
      jdStatus={statusOf("jd")}
      cfStatus={statusOf("competencyFramework")}
      employeeCount={empCount}
      employeeSummary={{
        count: statusOf("employeeMaster") === "applied" ? `${empCount.toLocaleString()} employees imported` : null,
        fileName: typeof empStats.source === "string" ? empStats.source : empBatch?.fileName ?? null,
        updatedAt: empBatch?.updatedAt.toISOString() ?? null,
        flagged, excluded,
      }}
      jdSummary={summaryOf("jd")}
      cfSummary={summaryOf("competencyFramework")}
      declaredHeadcount={org.declaredHeadcount ?? null}
      meter={readiness.meter}
      meterAcknowledged={readiness.acknowledged}
      gateReason={readiness.reason}
      frameworkBuilt={skillCount > 0}
      context={ctx}
      orgName={org.name}
    />
  );
}
