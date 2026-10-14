// Load / shape the org's HRIS connection. Secrets stay server-side: the public view only says
// which secret fields are set.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { decryptSecrets } from "./crypto";
import { providerMeta, type HrisProvider } from "./providers";

export interface PublicConnection {
  provider: HrisProvider;
  config: Record<string, string>;
  secretsSet: string[];
  fieldMap: Record<string, string> | null;
  status: string;
  lastTestAt: string | null;
  lastSyncAt: string | null;
  lastSyncStats: Record<string, number> | null;
  lastError: string | null;
}

const parse = <T,>(s: string | null | undefined, fallback: T): T => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };

export async function loadConnection(organisationId: string) {
  const row = await prisma.hrisConnection.findUnique({ where: { organisationId } });
  if (!row) return null;
  return {
    row,
    provider: row.provider as HrisProvider,
    config: parse<Record<string, string>>(row.configJson, {}),
    secrets: decryptSecrets(row.secretEnc),
    fieldMap: parse<Record<string, string> | null>(row.fieldMapJson, null),
  };
}

export function toPublic(c: NonNullable<Awaited<ReturnType<typeof loadConnection>>>): PublicConnection {
  const meta = providerMeta(c.provider);
  return {
    provider: c.provider,
    config: c.config,
    secretsSet: (meta?.fields || []).filter((f) => f.secret && c.secrets[f.key]).map((f) => f.key),
    fieldMap: c.fieldMap,
    status: c.row.status,
    lastTestAt: c.row.lastTestAt?.toISOString() ?? null,
    lastSyncAt: c.row.lastSyncAt?.toISOString() ?? null,
    lastSyncStats: parse(c.row.lastSyncStatsJson, null),
    lastError: c.row.lastError,
  };
}
