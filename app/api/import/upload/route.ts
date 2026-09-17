import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";

// Upload a Job-Description pack or the competency framework file. Files are saved to local
// storage now; AI parsing/validation happens in the Framework phase (Phase 2).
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
    await fs.writeFile(filePath, Buffer.from(await file.arrayBuffer()));

    await prisma.importBatch.upsert({
      where: { organisationId_source: { organisationId: org.id, source } },
      update: { status: "applied", method: "Upload", fileName: file.name, filePath, statsJson: JSON.stringify({ size: file.size }) },
      create: { organisationId: org.id, source, status: "applied", method: "Upload", fileName: file.name, filePath, statsJson: JSON.stringify({ size: file.size }) },
    });

    await logActivity({
      actor: user, category: "Data Import",
      action: `Uploaded ${SOURCE_LABEL[source]} (${file.name})`,
      entityType: "ImportBatch", entityId: org.id,
    });

    return NextResponse.json({ ok: true, fileName: file.name });
  });
}
