// File storage for uploads (import workbooks, JD documents, organisation logos).
//
// Three backends, chosen by environment (first match wins):
//  - Neon Object Storage (S3-compatible, private bucket) when AWS_ENDPOINT_URL_S3 and the AWS_*
//    credentials pulled by `neon env pull` are set. Bucket: STORAGE_BUCKET (default "tna-docs",
//    declared in neon.ts). Stored refs look like "s3:uploads/<org>/<uuid>-<file>".
//  - Vercel Blob (private store) when BLOB_READ_WRITE_TOKEN is set. Refs "blob:uploads/...".
//  - Local disk under storage/uploads otherwise (localhost, docker, a VM). Stored refs are the
//    absolute file path, which is also what rows written before this module hold.
// Serverless hosts (Vercel) have no persistent disk, so one of the first two is required there.
// Refs written by any backend stay readable as long as that backend's env is still configured.
//
// Callers keep the returned ref in the database (ImportBatch.filePath, Organisation.logoPath) and
// read it back with readStoredFile(). Refs are validated so a client-supplied value can never
// point outside the upload area.
import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { S3Client } from "@aws-sdk/client-s3";

const LOCAL_ROOT = path.join(process.cwd(), "storage", "uploads");
const BLOB_PREFIX = "blob:";
const S3_PREFIX = "s3:";
const BLOB_DIR = "uploads/";

const useS3 = () => !!(process.env.AWS_ENDPOINT_URL_S3 && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const bucket = () => process.env.STORAGE_BUCKET || "tna-docs";

let s3: S3Client | undefined;
async function s3Client(): Promise<S3Client> {
  if (!s3) {
    const { S3Client } = await import("@aws-sdk/client-s3");
    // Endpoint, region and credentials come from the standard AWS_* env vars.
    s3 = new S3Client({ forcePathStyle: true }); // Neon requires path-style addressing
  }
  return s3;
}

/** Keep only safe filename characters in one path segment. */
const segment = (s: string) => s.replace(/[^\w.\-]+/g, "_").replace(/^\.+/, "_") || "_";

/**
 * Save an upload and return its stored ref.
 * @param folder  sub-folder, normally the organisation id
 * @param name    file name (sanitised here)
 */
export async function saveUpload(folder: string, name: string, buf: Buffer, contentType?: string): Promise<string> {
  const rel = `${segment(folder)}/${segment(name)}`;
  if (useS3()) {
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const key = `${BLOB_DIR}${segment(folder)}/${randomUUID()}-${segment(name)}`;
    await (await s3Client()).send(new PutObjectCommand({
      Bucket: bucket(), Key: key, Body: buf, ContentType: contentType || "application/octet-stream",
    }));
    return S3_PREFIX + key;
  }
  if (useBlob()) {
    const { put } = await import("@vercel/blob");
    const res = await put(BLOB_DIR + rel, buf, {
      access: "private",
      addRandomSuffix: true,
      contentType: contentType || "application/octet-stream",
    });
    return BLOB_PREFIX + res.pathname;
  }
  const filePath = path.join(LOCAL_ROOT, rel);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, buf);
  return filePath;
}

/** True when a ref points inside the upload area (blob or local). */
export function isUploadRef(ref: string | null | undefined): ref is string {
  if (!ref) return false;
  const remote = ref.startsWith(BLOB_PREFIX) ? BLOB_PREFIX : ref.startsWith(S3_PREFIX) ? S3_PREFIX : null;
  if (remote) {
    const p = ref.slice(remote.length);
    return p.startsWith(BLOB_DIR) && !p.includes("..");
  }
  return path.resolve(ref).startsWith(LOCAL_ROOT + path.sep);
}

/** Normalise a valid ref (resolves local paths); undefined when the ref is not an upload. */
export function normaliseUploadRef(ref: string | null | undefined): string | undefined {
  if (!isUploadRef(ref)) return undefined;
  return ref.startsWith(BLOB_PREFIX) || ref.startsWith(S3_PREFIX) ? ref : path.resolve(ref);
}

/** Read a stored upload; null when the ref is invalid or the file is gone. */
export async function readStoredFile(ref: string | null | undefined): Promise<Buffer | null> {
  if (!isUploadRef(ref)) return null;
  if (ref.startsWith(S3_PREFIX)) {
    try {
      const { GetObjectCommand } = await import("@aws-sdk/client-s3");
      const res = await (await s3Client()).send(new GetObjectCommand({ Bucket: bucket(), Key: ref.slice(S3_PREFIX.length) }));
      const bytes = await res.Body?.transformToByteArray();
      return bytes ? Buffer.from(bytes) : null;
    } catch (e) {
      console.error("[storage] object read failed", ref, e);
      return null;
    }
  }
  if (ref.startsWith(BLOB_PREFIX)) {
    try {
      const { get } = await import("@vercel/blob");
      const res = await get(ref.slice(BLOB_PREFIX.length), { access: "private" });
      if (!res || res.statusCode !== 200) return null;
      return Buffer.from(await new Response(res.stream).arrayBuffer());
    } catch (e) {
      console.error("[storage] blob read failed", ref, e);
      return null;
    }
  }
  return fs.readFile(path.resolve(ref)).catch(() => null);
}

/** File name of a ref, for extension checks. */
export const refName = (ref: string) => ref.split("/").pop() || ref;
