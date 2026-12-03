// File storage for uploads (import workbooks, JD documents, organisation logos).
//
// Two backends, chosen by environment:
//  - Vercel Blob (private store) when BLOB_READ_WRITE_TOKEN is set — required on Vercel, whose
//    functions have no persistent disk. Stored refs look like "blob:uploads/<org>/<file>".
//  - Local disk under storage/uploads otherwise (localhost, docker, a VM). Stored refs are the
//    absolute file path, which is also what rows written before this module hold.
//
// Callers keep the returned ref in the database (ImportBatch.filePath, Organisation.logoPath) and
// read it back with readStoredFile(). Refs are validated so a client-supplied value can never
// point outside the upload area.
import "server-only";
import { promises as fs } from "fs";
import path from "path";

const LOCAL_ROOT = path.join(process.cwd(), "storage", "uploads");
const BLOB_PREFIX = "blob:";
const BLOB_DIR = "uploads/";

const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;

/** Keep only safe filename characters in one path segment. */
const segment = (s: string) => s.replace(/[^\w.\-]+/g, "_").replace(/^\.+/, "_") || "_";

/**
 * Save an upload and return its stored ref.
 * @param folder  sub-folder, normally the organisation id
 * @param name    file name (sanitised here)
 */
export async function saveUpload(folder: string, name: string, buf: Buffer, contentType?: string): Promise<string> {
  const rel = `${segment(folder)}/${segment(name)}`;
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
  if (ref.startsWith(BLOB_PREFIX)) {
    const p = ref.slice(BLOB_PREFIX.length);
    return p.startsWith(BLOB_DIR) && !p.includes("..");
  }
  return path.resolve(ref).startsWith(LOCAL_ROOT + path.sep);
}

/** Normalise a valid ref (resolves local paths); undefined when the ref is not an upload. */
export function normaliseUploadRef(ref: string | null | undefined): string | undefined {
  if (!isUploadRef(ref)) return undefined;
  return ref.startsWith(BLOB_PREFIX) ? ref : path.resolve(ref);
}

/** Read a stored upload; null when the ref is invalid or the file is gone. */
export async function readStoredFile(ref: string | null | undefined): Promise<Buffer | null> {
  if (!isUploadRef(ref)) return null;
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
