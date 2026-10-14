// At-rest encryption for HRIS credentials (AES-256-GCM). Key comes from HRIS_SECRET_KEY,
// falling back to SESSION_SECRET so a fresh deploy works without extra configuration.
// Rotating the key invalidates stored credentials — the admin simply re-enters them.
import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function key(): Buffer {
  const raw = process.env.HRIS_SECRET_KEY || process.env.SESSION_SECRET || "dev-insecure-secret-please-set-SESSION_SECRET-32+";
  return createHash("sha256").update(`hris:${raw}`).digest();
}

export function encryptSecrets(data: Record<string, string>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function decryptSecrets(blob: string | null | undefined): Record<string, string> {
  if (!blob) return {};
  const [v, iv, tag, enc] = blob.split(".");
  if (v !== "v1" || !iv || !tag || !enc) return {};
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]).toString("utf8"));
  } catch {
    return {}; // key rotated or blob tampered — treat as "no credentials stored"
  }
}
