// Minimal CSV parser (handles quoted fields, escaped quotes, CRLF). Client + server safe.
export function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  const pushField = () => { row.push(field); field = ""; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      pushField();
    } else if (c === "\n") {
      pushRow();
    } else if (c === "\r") {
      // handle CRLF and lone CR
      if (text[i + 1] === "\n") { pushRow(); i++; } else pushRow();
    } else {
      field += c;
    }
  }
  // last field/row if file doesn't end with newline
  if (field.length > 0 || row.length > 0) pushRow();

  // drop trailing empty rows
  const cleaned = rows.filter((r) => r.some((v) => v.trim() !== ""));
  const headers = (cleaned.shift() || []).map((h) => h.trim());
  return { headers, rows: cleaned };
}
