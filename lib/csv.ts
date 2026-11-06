// Minimal CSV parser (handles quoted fields, escaped quotes, CRLF). Client + server safe.

/** Every row of a delimited text file, blank rows included, so row numbers match the spreadsheet
 *  (row 1 = grid[0]). The delimiter defaults to comma; pass "\t" for TSV. */
export function parseCSVGrid(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  const src = text.replace(/^﻿/, ""); // strip a UTF-8 BOM

  const pushField = () => { row.push(field); field = ""; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delimiter) {
      pushField();
    } else if (c === "\n") {
      pushRow();
    } else if (c === "\r") {
      // handle CRLF and lone CR
      if (src[i + 1] === "\n") { pushRow(); i++; } else pushRow();
    } else {
      field += c;
    }
  }
  // last field/row if file doesn't end with newline
  if (field.length > 0 || row.length > 0) pushRow();
  return rows;
}

/** Guess comma vs tab vs semicolon from the first few lines. */
export function sniffDelimiter(text: string): string {
  const head = text.split(/\r?\n/).slice(0, 10).join("\n");
  const count = (d: string) => head.split(d).length - 1;
  const c = count(","), t = count("\t"), s = count(";");
  if (t > c && t >= s) return "\t";
  if (s > c && s > t) return ";";
  return ",";
}

export function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  // drop empty rows; the first remaining row is the header
  const cleaned = parseCSVGrid(text).filter((r) => r.some((v) => v.trim() !== ""));
  const headers = (cleaned.shift() || []).map((h) => h.trim());
  return { headers, rows: cleaned };
}
