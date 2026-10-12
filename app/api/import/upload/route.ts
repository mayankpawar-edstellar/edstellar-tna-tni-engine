import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { readWorkbook, sheetObjects, col } from "@/lib/framework/workbook";
import { parseStructuredWorkbooks } from "@/lib/framework/build";

// Upload a Job-Description workbook or the (optional) competency framework file. Files are saved
// to local storage; a structured workbook is read straight away so the upload reports what it
// found. The framework itself is built in the Framework step.
const SOURCE_LABEL: Record<string, string> = { jd: "Job Descriptions", competencyFramework: "Competency framework" };
const STORAGE = path.join(process.cwd(), "storage", "uploads");

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete organisation setup first." }, { status: 400 });

    const form = await req.formData();
    const source = String(form.get("source") || "");
    if (source !== "jd" && source !== "competencyFramework") {
      return NextResponse.json({ error: "Unknown source" }, { status: 400 });
    }
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "No file provided" }, { status: 400 });

    const dir = path.join(STORAGE, org.id);
    await fs.mkdir(dir, { recursive: true });
    const safeName = `${source}-${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
    const filePath = path.join(dir, safeName);
    const buf = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(filePath, buf);

    // Read structured workbooks now so the upload confirms what the build will use.
    let summary: string | null = null;
    const sheets = readWorkbook(buf, file.name);
    if (sheets && source === "jd") {
      const parsed = parseStructuredWorkbooks(sheets, null);
      summary = parsed ? `${parsed.jd.roles.length} roles parsed` : "no role → skill sheet found — will be parsed as free text with AI";
    } else if (sheets && source === "competencyFramework") {
      const tax = sheets.flatMap((sh) => sheetObjects(sh, ["Domain", "Skill"]));
      const dict = sheets.flatMap((sh) => sheetObjects(sh, ["Competency", "Definition"]));
      const domains = new Set(tax.map((r) => col(r, "Domain")).filter(Boolean));
      summary = `${tax.length} skills in ${domains.size} domains · ${dict.length} competencies parsed`;
    }

    await prisma.importBatch.upsert({
      where: { organisationId_source: { organisationId: org.id, source } },
      update: { status: "applied", method: "Upload", fileName: file.name, filePath, statsJson: JSON.stringify({ size: file.size, summary }) },
      create: { organisationId: org.id, source, status: "applied", method: "Upload", fileName: file.name, filePath, statsJson: JSON.stringify({ size: file.size, summary }) },
    });

    await logActivity({
      actor: user, category: "Data Import",
      action: `Uploaded ${SOURCE_LABEL[source]} (${file.name}${summary ? ` — ${summary}` : ""})`,
      entityType: "ImportBatch", entityId: org.id,
    });

    return NextResponse.json({ ok: true, fileName: file.name, summary });
  });
}
