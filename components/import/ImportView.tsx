import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";
import { ImportHub, type BatchStatus } from "@/components/import/ImportHub";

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

  const batches = await prisma.importBatch.findMany({ where: { organisationId: org.id } });
  const empCount = await prisma.employee.count({ where: { organisationId: org.id, active: true } });
  const skillCount = await prisma.skill.count({ where: { organisationId: org.id, retired: false } });
  const statusOf = (source: string): BatchStatus =>
    (batches.find((b) => b.source === source)?.status as BatchStatus) || "not_started";

  return (
    <ImportHub
      employeeStatus={statusOf("employeeMaster")}
      jdStatus={statusOf("jd")}
      cfStatus={statusOf("competencyFramework")}
      employeeCount={empCount}
      frameworkBuilt={skillCount > 0}
    />
  );
}
