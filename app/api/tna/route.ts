import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { isConfigured } from "@/lib/ai/provider";
import { computeTnaReport } from "@/lib/analysis/tna";
import { generateTnaNarrative } from "@/lib/ai/tna-narrative";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";

// TNA Report actions: generate AI narrative, edit narrative, approve & lock (HR Head).
const schema = z.object({ action: z.enum(["generate", "saveNarrative", "lock"]), narrative: z.any().optional() });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const body = schema.parse(await req.json());

    if (body.action === "generate") {
      assertCan(user, "tna.run", "F");
      if (!isConfigured()) return NextResponse.json({ error: "AI is not configured." }, { status: 503 });
      const data = await computeTnaReport(org.id);
      const narrative = await generateTnaNarrative(org.name, data);
      await prisma.tnaReport.upsert({
        where: { organisationId: org.id },
        update: { narrativeJson: JSON.stringify(narrative) },
        create: { organisationId: org.id, narrativeJson: JSON.stringify(narrative) },
      });
      await logActivity({ actor: user, category: "Report", action: "Generated TNA report narrative (AI)", entityType: "TnaReport", entityId: org.id });
      return NextResponse.json({ ok: true, narrative });
    }

    if (body.action === "saveNarrative") {
      assertCan(user, "tna.run", "E");
      await prisma.tnaReport.upsert({
        where: { organisationId: org.id },
        update: { narrativeJson: JSON.stringify(body.narrative) },
        create: { organisationId: org.id, narrativeJson: JSON.stringify(body.narrative) },
      });
      return NextResponse.json({ ok: true });
    }

    // lock
    assertCan(user, "tna.approve", "A"); // HR Head
    const report = await prisma.tnaReport.findUnique({ where: { organisationId: org.id } });
    if (!report) return NextResponse.json({ error: "Generate the report first." }, { status: 409 });
    if (report.status === "locked") return NextResponse.json({ error: "Report is already locked." }, { status: 409 });
    await prisma.tnaReport.update({ where: { organisationId: org.id }, data: { status: "locked", approvedByName: user.name + " · " + ROLE_META[user.role].label, approvedAt: new Date() } });
    await logActivity({ actor: user, category: "Report", action: "Approved & locked the TNA report", entityType: "TnaReport", entityId: org.id });
    await notify({ event: "tna.published", title: "TNA report published", recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD"] });
    return NextResponse.json({ ok: true });
  });
}
