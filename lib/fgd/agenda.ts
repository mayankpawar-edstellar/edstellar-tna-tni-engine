// Survey Analysis → Focus Groups hand-off (BRD v2.1 §6.5/§6.6). Survey.agendaJson is written by the
// survey module: the gaps-to-probe agenda, one probe question per finding with its selection reason.

export interface AgendaItem {
  question: string; item: string; itemType: string; itemKey: string | null;
  gap: number | null; criticality: string | null; headcount: number | null; reason: string;
}

export function parseAgenda(json: string | null | undefined): AgendaItem[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    return v.filter((x) => x && typeof x === "object").map((x) => ({
      question: String(x.question ?? ""), item: String(x.item ?? ""), itemType: String(x.itemType ?? "skill"),
      itemKey: x.itemKey ? String(x.itemKey) : null,
      gap: typeof x.gap === "number" ? x.gap : x.gap != null && !isNaN(+x.gap) ? +x.gap : null,
      criticality: x.criticality ? String(x.criticality) : null,
      headcount: typeof x.headcount === "number" ? x.headcount : null,
      reason: String(x.reason ?? ""),
    })).filter((a) => a.item || a.question);
  } catch { return []; }
}

/** The survey finding a theme tests, as shown on the theme card ("Item — gap 1.5 (C1)"). */
export function agendaFinding(a: AgendaItem): string {
  const bits = [a.gap != null ? `gap ${a.gap}` : null, a.criticality].filter(Boolean);
  return bits.length ? `${a.item} — ${bits[0]}${bits[1] ? ` (${bits[1]})` : ""}` : a.item;
}
