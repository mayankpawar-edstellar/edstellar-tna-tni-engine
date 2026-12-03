import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";
import { saveUpload, readStoredFile, refName } from "@/lib/storage";

// Organisation logo for the report cover (BRD v2.1 §7.1): PNG or SVG, replaceable. Stored under
// with the other uploads (lib/storage); Organisation.logoPath holds the stored ref.
const MAX_BYTES = 2 * 1024 * 1024;

export async function GET() {
  const t = await getT();
  return handle(async () => {
    await requireApiUser();
    const org = await getActiveOrg();
    if (!org?.logoPath) return NextResponse.json({ error: t("No logo") }, { status: 404 });
    const buf = await readStoredFile(org.logoPath);
    if (!buf) return NextResponse.json({ error: t("No logo") }, { status: 404 });
    const svg = refName(org.logoPath).toLowerCase().endsWith(".svg");
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": svg ? "image/svg+xml" : "image/png",
        "Cache-Control": "private, no-cache",
        // SVG may carry script: never let it run when the file is opened directly.
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "org.setup", "F");
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: t("No file provided") }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: t("The logo must be 2 MB or smaller.") }, { status: 400 });
    const buf = Buffer.from(await file.arrayBuffer());
    const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isSvg = /\.svg$/i.test(file.name) && /<svg[\s>]/i.test(buf.subarray(0, 4096).toString("utf8"));
    if (!isPng && !isSvg) return NextResponse.json({ error: t("The logo must be a PNG or SVG file.") }, { status: 400 });

    const org = await getActiveOrg();
    const filePath = await saveUpload(org?.id || "_setup", `logo-${Date.now()}.${isPng ? "png" : "svg"}`, buf, isPng ? "image/png" : "image/svg+xml");

    // With an organisation in place the logo is replaced immediately; otherwise setup saves the path.
    if (org) {
      await prisma.organisation.update({ where: { id: org.id }, data: { logoPath: filePath } });
      await logActivity({ actor: user, category: "Setup", action: `${org.logoPath ? "Replaced" : "Uploaded"} the organisation logo (${file.name})`, entityType: "Organisation", entityId: org.id });
    }
    return NextResponse.json({ ok: true, logoPath: filePath, fileName: file.name });
  });
}
