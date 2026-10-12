// Minimal server-side .xlsx reader (no dependency): an .xlsx is a zip of XML parts. Reads the
// central directory, inflates the workbook / shared-strings / sheet parts with zlib, and returns
// each sheet as a grid of strings. Enough for the structured JD and competency-framework
// workbooks the Data Import hub accepts (BRD §6.1/§6.2); CSV files are handled by lib/csv.
import "server-only";
import { inflateRawSync } from "zlib";
import { parseCSV } from "@/lib/csv";

export interface Sheet { name: string; rows: string[][] }

function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  // End-of-central-directory record: scan back from the end for its signature.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a valid .xlsx (zip) file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(local + 26), lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(start, start + compSize);
    if (method === 0) out.set(name, Buffer.from(data));
    else if (method === 8) out.set(name, inflateRawSync(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
const textOf = (xml: string) => decode((xml.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join(""));

function colIndex(ref: string): number {
  const letters = (ref.match(/^[A-Z]+/) || ["A"])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function readXlsx(buf: Buffer): Sheet[] {
  const files = unzip(buf);
  const str = (k: string) => files.get(k)?.toString("utf8") ?? "";
  const shared = (str("xl/sharedStrings.xml").match(/<si>[\s\S]*?<\/si>/g) || []).map(textOf);
  // Sheet name → part path via the workbook relationships.
  const rels = new Map<string, string>();
  for (const m of str("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/Id="([^"]+)"/)?.[1], target = m[0].match(/Target="([^"]+)"/)?.[1];
    if (id && target) rels.set(id, target.replace(/^\/?xl\//, "").replace(/^\//, ""));
  }
  const sheets: Sheet[] = [];
  for (const m of str("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
    const name = decode(m[0].match(/name="([^"]+)"/)?.[1] ?? "Sheet");
    const rid = m[0].match(/r:id="([^"]+)"/)?.[1];
    const xml = str("xl/" + (rid ? rels.get(rid) : ""));
    const rows: string[][] = [];
    for (const r of xml.match(/<row\b[\s\S]*?<\/row>/g) || []) {
      const row: string[] = [];
      for (const c of r.match(/<c\b[^>]*\/>|<c\b[\s\S]*?<\/c>/g) || []) {
        const head = c.match(/<c\b[^>]*>/)?.[0] ?? c;
        const ref = head.match(/r="([A-Z]+\d+)"/)?.[1];
        const t = head.match(/t="([^"]+)"/)?.[1];
        const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let val = "";
        if (t === "s" && v != null) val = shared[Number(v)] ?? "";
        else if (t === "inlineStr") val = textOf(c);
        else if (v != null) val = decode(v);
        row[ref ? colIndex(ref) : row.length] = val.trim();
      }
      rows.push(Array.from(row, (x) => x ?? ""));
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

/** Read an uploaded workbook (.xlsx) or a CSV as sheets. Returns null for anything else. */
export function readWorkbook(buf: Buffer, fileName: string): Sheet[] | null {
  if (/\.xlsx$/i.test(fileName) || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    try { return readXlsx(buf); } catch { return null; }
  }
  if (/\.(csv|tsv)$/i.test(fileName)) {
    const { headers, rows } = parseCSV(buf.toString("utf8"));
    return [{ name: fileName, rows: [headers, ...rows] }];
  }
  return null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/** Rows of a sheet as objects keyed by header. The header row is the first row containing every
 *  key column (title/description rows above it are skipped). */
export function sheetObjects(sheet: Sheet | undefined, keys: string[]): Record<string, string>[] {
  if (!sheet) return [];
  const want = keys.map(norm);
  const hi = sheet.rows.findIndex((r) => want.every((k) => r.some((c) => norm(c) === k)));
  if (hi < 0) return [];
  const hdr = sheet.rows[hi];
  return sheet.rows.slice(hi + 1)
    .filter((r) => r.some((c) => c))
    .map((r) => Object.fromEntries(hdr.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

/** Case/spacing-insensitive column read. */
export function col(row: Record<string, string>, ...names: string[]): string {
  const want = names.map(norm);
  const k = Object.keys(row).find((h) => want.includes(norm(h)));
  return k ? row[k] : "";
}

/** Plain-text rendering of a workbook (sheet → tab-separated rows) for the AI parser. */
export function workbookText(sheets: Sheet[]): string {
  return sheets.map((s) => `## ${s.name}\n` + s.rows.filter((r) => r.some(Boolean)).map((r) => r.join("\t")).join("\n")).join("\n\n");
}
