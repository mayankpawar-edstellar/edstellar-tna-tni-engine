import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { providerMeta } from "@/lib/hris/providers";
import { pullEmployees, HrisError } from "@/lib/hris/connectors";
import { loadConnection } from "@/lib/hris/connection";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Pull the active workforce from the connected HRIS. Nothing is written to employees here —
// the records go back to the importer as a "sheet" (headers + rows) for mapping, dry-run and apply.
export async function POST() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "data.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const c = await loadConnection(org.id);
    if (!c) return NextResponse.json({ error: t("No HRIS connector configured.") }, { status: 404 });

    let pulled;
    try {
      pulled = await pullEmployees(c.provider, c.config, c.secrets);
    } catch (e) {
      if (e instanceof HrisError) await prisma.hrisConnection.update({ where: { organisationId: org.id }, data: { status: "error", lastError: e.message } });
      throw e;
    }
    await prisma.hrisConnection.update({ where: { organisationId: org.id }, data: { status: "connected", lastError: null, lastTestAt: new Date() } });
    if (pulled.records.length === 0) return NextResponse.json({ error: t("The HRIS returned no employee records.") }, { status: 422 });

    // Saved mapping first, then the provider's known field names; the client fills gaps with synonyms.
    const known = { ...(providerMeta(c.provider)?.defaultMap || {}), ...(c.fieldMap || {}) };
    const mapping: Record<string, string> = {};
    for (const h of pulled.headers) if (known[h]) mapping[h] = known[h];

    return NextResponse.json({
      headers: pulled.headers,
      data: pulled.records.map((r) => pulled.headers.map((h) => r[h] ?? "")),
      mapping,
      defaultConsent: c.config.defaultConsent === "true",
      provider: providerMeta(c.provider)?.name,
    });
  });
}
