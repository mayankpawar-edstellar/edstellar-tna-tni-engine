// Dependency-free spreadsheet reader for the browser (BRD v2.1 §6.1 Excel / CSV intake).
// .xlsx is a zip of XML parts: the central directory is read with a DataView, deflated parts are
// inflated with the platform DecompressionStream("deflate-raw"), and sheets are read with the same
// regex XML walk as the server reader (lib/framework/workbook.ts). .csv / .tsv go through lib/csv.
// Legacy binary .xls (BIFF in an OLE container) cannot be read without a library — it is detected
// and the user is asked to save as .xlsx. Spreadsheet row numbers are kept so validation messages
// can cite them. Pure apart from DecompressionStream (also available in Node ≥ 18).
import { parseCSVGrid, sniffDelimiter } from "@/lib/csv";
import { tx } from "@/lib/i18n/config";

export interface SheetRow { n: number; cells: string[] } // n = 1-based spreadsheet row number
export interface SheetGrid { name: string; rows: SheetRow[] }

/** Exact BRD wording for any unreadable upload. */
export const UNREADABLE = tx("Could not read that file — is it a valid .xlsx/.csv?");
export const NO_HEADER = tx("No ‘Employee ID’ header row found");
export const LEGACY_XLS = tx("This is a legacy Excel 97–2003 (.xls) workbook, which can't be read in the browser. Open it in Excel and use File › Save As › Excel Workbook (.xlsx), then upload the .xlsx.");

export class SheetError extends Error {}

// --------------------------------------------------------------------------- zip
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf: Uint8Array): Promise<Map<string, Uint8Array>> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out = new Map<string, Uint8Array>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SheetError(UNREADABLE);
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const utf8 = new TextDecoder("utf-8");
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = utf8.decode(buf.subarray(p + 46, p + 46 + nameLen));
    // Only the parts we read are inflated (worksheets, shared strings, workbook + rels).
    if (/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name)) {
      const lNameLen = dv.getUint16(local + 26, true), lExtraLen = dv.getUint16(local + 28, true);
      const start = local + 30 + lNameLen + lExtraLen;
      const data = buf.subarray(start, start + compSize);
      if (method === 0) out.set(name, data);
      else if (method === 8) out.set(name, await inflateRaw(data));
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// --------------------------------------------------------------------------- xlsx
const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
// Rich-text runs: join every <t>, ignoring phonetic (<rPh>) runs.
const textOf = (xml: string) =>
  decode((xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join(""));

function colIndex(ref: string): number {
  const letters = (ref.match(/^[A-Z]+/) || ["A"])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export async function readXlsxBytes(buf: Uint8Array): Promise<SheetGrid[]> {
  const files = await unzip(buf);
  const td = new TextDecoder("utf-8");
  const str = (k: string) => { const f = files.get(k); return f ? td.decode(f) : ""; };
  const wb = str("xl/workbook.xml");
  if (!wb) throw new SheetError(UNREADABLE);
  const shared = (str("xl/sharedStrings.xml").match(/<si>[\s\S]*?<\/si>/g) || []).map(textOf);
  const rels = new Map<string, string>();
  for (const m of str("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/Id="([^"]+)"/)?.[1], target = m[0].match(/Target="([^"]+)"/)?.[1];
    if (id && target) rels.set(id, target.replace(/^\/?xl\//, "").replace(/^\//, ""));
  }
  const sheets: SheetGrid[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = decode(m[0].match(/name="([^"]+)"/)?.[1] ?? "Sheet");
    const rid = m[0].match(/r:id="([^"]+)"/)?.[1];
    const xml = str("xl/" + (rid ? rels.get(rid) : ""));
    const rows: SheetRow[] = [];
    let last = 0;
    for (const r of xml.match(/<row\b[^>]*\/>|<row\b[\s\S]*?<\/row>/g) || []) {
      const rn = Number(r.match(/<row\b[^>]*\br="(\d+)"/)?.[1]) || last + 1;
      last = rn;
      const cells: string[] = [];
      for (const c of r.match(/<c\b[^>]*\/>|<c\b[\s\S]*?<\/c>/g) || []) {
        const head = c.match(/<c\b[^>]*>/)?.[0] ?? c;
        const ref = head.match(/\br="([A-Z]+\d+)"/)?.[1];
        const t = head.match(/\bt="([^"]+)"/)?.[1];
        const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let val = "";
        if (t === "s" && v != null) val = shared[Number(v)] ?? "";
        else if (t === "inlineStr") val = textOf(c);
        else if (t === "b" && v != null) val = v === "1" ? "TRUE" : "FALSE";
        else if (v != null) val = decode(v);
        cells[ref ? colIndex(ref) : cells.length] = val.trim();
      }
      rows.push({ n: rn, cells: Array.from(cells, (x) => x ?? "") });
    }
    sheets.push({ name, rows });
  }
  if (!sheets.length) throw new SheetError(UNREADABLE);
  return sheets;
}

// --------------------------------------------------------------------------- entry point
function textGrid(text: string, name: string): SheetGrid[] {
  // A binary file renamed to .csv shows NUL / control bytes — not a spreadsheet.
  if (/[\u0000-\u0008\u000E-\u001A]/.test(text.slice(0, 4096))) throw new SheetError(UNREADABLE);
  const grid = parseCSVGrid(text, sniffDelimiter(text));
  const rows = grid.map((cells, i) => ({ n: i + 1, cells: cells.map((c) => c.trim()) }));
  if (!rows.some((r) => r.cells.some(Boolean))) throw new SheetError(UNREADABLE);
  return [{ name, rows }];
}

/** Read an uploaded spreadsheet in the browser. Throws SheetError with a user-facing message. */
export async function readSpreadsheet(file: File): Promise<SheetGrid[]> {
  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] || "").toLowerCase();
  if (!["xlsx", "xlsm", "xls", "csv", "tsv", "txt"].includes(ext)) throw new SheetError(UNREADABLE);
  let buf: Uint8Array;
  try { buf = new Uint8Array(await file.arrayBuffer()); } catch { throw new SheetError(UNREADABLE); }
  if (!buf.length) throw new SheetError(UNREADABLE);
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  const isOle = buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
  try {
    if (isZip) return await readXlsxBytes(buf);
    if (isOle) throw new SheetError(ext === "xls" ? LEGACY_XLS : UNREADABLE);
    if (ext === "xlsx" || ext === "xlsm") throw new SheetError(UNREADABLE);
    // .csv / .tsv / .txt, and ".xls" files that are really delimited text exports.
    const text = new TextDecoder("utf-8").decode(buf);
    if (/^\s*</.test(text)) throw new SheetError(ext === "xls" ? LEGACY_XLS : UNREADABLE); // HTML/XML "xls"
    return textGrid(text, file.name);
  } catch (e) {
    if (e instanceof SheetError) throw e;
    throw new SheetError(UNREADABLE);
  }
}

// --------------------------------------------------------------------------- employee table
export interface StagedTable {
  sheetName: string;
  headerRow: number; // spreadsheet row number of the header
  headers: string[];
  rows: SheetRow[]; // data rows after the header, blank rows removed, row numbers kept
}

const normHead = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const ID_HEADERS = new Set(["employeeid", "empid", "employeeno", "empno", "employeenumber", "employeecode"]);

/** Sheet whose name contains "Employee" (else the first); header = first row with an Employee ID
 *  column — title, note and blank rows above it are skipped. Throws NO_HEADER when absent. */
export function locateEmployeeTable(sheets: SheetGrid[]): StagedTable {
  const sheet = sheets.find((s) => /employee/i.test(s.name)) || sheets[0];
  if (!sheet) throw new SheetError(NO_HEADER);
  let hi = sheet.rows.findIndex((r) => r.cells.some((c) => normHead(c) === "employeeid"));
  if (hi < 0) hi = sheet.rows.findIndex((r) => r.cells.some((c) => ID_HEADERS.has(normHead(c))));
  if (hi < 0) throw new SheetError(NO_HEADER);
  const hdr = sheet.rows[hi].cells;
  // Keep only columns with a header; disambiguate repeated header names so mapping stays per-column.
  const seen = new Map<string, number>();
  const headers = hdr.map((h) => {
    const base = h.trim() || "";
    if (!base) return "";
    const k = seen.get(base) || 0; seen.set(base, k + 1);
    return k ? `${base} (${k + 1})` : base;
  });
  const keep = headers.map((h, i) => (h ? i : -1)).filter((i) => i >= 0);
  const rows = sheet.rows.slice(hi + 1)
    .map((r) => ({ n: r.n, cells: keep.map((i) => (r.cells[i] ?? "").trim()) }))
    .filter((r) => r.cells.some(Boolean));
  return { sheetName: sheet.name, headerRow: sheet.rows[hi].n, headers: keep.map((i) => headers[i]), rows };
}
