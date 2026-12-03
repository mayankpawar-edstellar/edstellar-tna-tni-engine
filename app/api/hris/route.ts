import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { encryptSecrets } from "@/lib/hris/crypto";
import { providerMeta } from "@/lib/hris/providers";
import { pullEmployees } from "@/lib/hris/connectors";
import { loadConnection, toPublic } from "@/lib/hris/connection";
import { getT } from "@/lib/i18n/server";

// GET — the org's connector (no secrets). POST — save | test | disconnect.
export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "data.import", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ connection: null });
    const c = await loadConnection(org.id);
    return NextResponse.json({ connection: c ? toPublic(c) : null });
  });
}

const settings = z.object({
  provider: z.enum(["workday", "successfactors", "bamboohr", "rest"]),
  config: z.record(z.string(), z.string().max(2000)).default({}),
  secrets: z.record(z.string(), z.string().max(4000)).default({}), // blank = keep the stored value
  defaultConsent: z.boolean().optional(),
});
const schema = z.discriminatedUnion("action", [
  settings.extend({ action: z.literal("save") }),
  settings.extend({ action: z.literal("test") }),
  z.object({ action: z.literal("disconnect") }),
]);

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "data.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const body = parsed.data;
    const existing = await loadConnection(org.id);

    if (body.action === "disconnect") {
      if (existing) await prisma.hrisConnection.delete({ where: { organisationId: org.id } });
      await logActivity({ actor: user, category: "Data Import", action: "Disconnected the HRIS connector (stored credentials deleted)", entityType: "HrisConnection", entityId: org.id });
      return NextResponse.json({ ok: true, connection: null });
    }

    const meta = providerMeta(body.provider)!;
    // Keep only fields this provider knows; secrets merge over stored ones when switching nothing.
    const sameProvider = existing?.provider === body.provider;
    const config: Record<string, string> = {};
    const secrets: Record<string, string> = {};
    for (const f of meta.fields) {
      if (f.secret) {
        const v = body.secrets[f.key]?.trim();
        if (v) secrets[f.key] = v;
        else if (sameProvider && existing?.secrets[f.key]) secrets[f.key] = existing.secrets[f.key];
      } else if (body.config[f.key] !== undefined) config[f.key] = body.config[f.key].trim();
    }
    config.defaultConsent = String(body.defaultConsent ?? (existing?.config.defaultConsent === "true"));
    const missing = meta.fields.filter((f) => !f.optional && !(f.secret ? secrets[f.key] : config[f.key]));
    if (missing.length) return NextResponse.json({ error: t("Missing: {fields}", { fields: missing.map((f) => f.label).join(", ") }) }, { status: 400 });

    // Test the settings as entered (possibly unsaved) — never touches the stored connector's status.
    if (body.action === "test") {
      const res = await pullEmployees(body.provider, config, secrets);
      return NextResponse.json({ ok: true, count: res.records.length, fields: res.headers.slice(0, 40) });
    }

    const data = {
      provider: body.provider,
      configJson: JSON.stringify(config),
      secretEnc: Object.keys(secrets).length ? encryptSecrets(secrets) : null,
      // A different provider means different field names — drop the saved mapping.
      ...(sameProvider ? {} : { fieldMapJson: null, status: "configured", lastError: null, lastSyncAt: null, lastSyncStatsJson: null }),
    };
    await prisma.hrisConnection.upsert({ where: { organisationId: org.id }, update: data, create: { organisationId: org.id, ...data } });
    await logActivity({ actor: user, category: "Data Import", action: `${existing ? "Updated" : "Configured"} the ${meta.name} HRIS connector`, entityType: "HrisConnection", entityId: org.id });
    const fresh = await loadConnection(org.id);
    return NextResponse.json({ ok: true, connection: fresh ? toPublic(fresh) : null });
  });
}
