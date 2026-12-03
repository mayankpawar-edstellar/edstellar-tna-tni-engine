// Minimal spreadsheet reader for the focus-group participant upload (server-only, no deps).
// Reads .csv via lib/csv and .xlsx by unzipping the workbook (node:zlib) and reading the first
// worksheet's cells (shared + inline strings). Returns rows as header → value objects.
import "server-only";
import { inflateRawSync } from "node:zlib";
import { parseCSV } from "@/lib/csv";
import { tx } from "@/lib/i18n/config";

function unzip(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  // End of central directory record (scan back over a possible comment).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error(tx("Not a valid .xlsx file"));
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const lName = buf.readUInt16LE(local + 26);
    const lExtra = buf.readUInt16LE(local + 28);
    const start = local + 30 + lName + lExtra;
    const raw = buf.subarray(start, start + csize);
    files.set(name, method === 8 ? inflateRawSync(raw) : Buffer.from(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, "&");

const textOf = (xml: string) => decode([...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));

function colIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, "").toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function readXlsx(buf: Buffer): string[][] {
  const files = unzip(buf);
  const shared = files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  const strings = [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const sheetName = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => +a.replace(/\D/g, "") - +b.replace(/\D/g, ""))[0];
  if (!sheetName) throw new Error(tx("No worksheet found in the workbook"));
  const xml = files.get(sheetName)!.toString("utf8");
  const rows: string[][] = [];
  for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const body = cm[2] ?? "";
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let val = "";
      if (type === "s" && v != null) val = strings[+v] ?? "";
      else if (type === "inlineStr") val = textOf(body);
      else if (v != null) val = decode(v);
      const idx = ref ? colIndex(ref) : row.length;
      while (row.length < idx) row.push("");
      row[idx] = val;
    }
    if (row.some((c) => c.trim() !== "")) rows.push(row);
  }
  return rows;
}

/** Parse an uploaded .csv / .xlsx into header-keyed row objects. */
export function readSheet(fileName: string, buf: Buffer): Record<string, string>[] {
  let headers: string[];
  let data: string[][];
  if (/\.xlsx$/i.test(fileName) || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    const rows = readXlsx(buf);
    headers = (rows.shift() ?? []).map((h) => h.trim());
    data = rows;
  } else if (/\.xls$/i.test(fileName)) {
    throw new Error(tx("Legacy .xls isn't supported — save the file as .xlsx or .csv."));
  } else {
    const r = parseCSV(buf.toString("utf8").replace(/^﻿/, ""));
    headers = r.headers;
    data = r.rows;
  }
  return data.map((r) => Object.fromEntries(headers.map((h, i) => [h, String(r[i] ?? "").trim()])));
}

/** Fuzzy header pick (prototype pick()): the column whose normalised name contains a key, trying
 *  keys in priority order so "Job level" isn't mistaken for a name column. */
export function pick(row: Record<string, string>, keys: string[]): string {
  const cols = Object.keys(row).map((kk) => [kk, kk.toLowerCase().replace(/[^a-z]/g, "")] as const);
  for (const t of keys) {
    const hit = cols.find(([, c]) => c === t) ?? cols.find(([, c]) => c.includes(t));
    if (hit) return String(row[hit[0]]).trim();
  }
  return "";
}
