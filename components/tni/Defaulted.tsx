import { useT } from "@/components/i18n/I18nProvider";

// "defaulted" badge (v2.1 §6.9, decision 9): shown next to a criticality or required level the engine
// filled in (criticality → domain default → C2; competency required level → 3). Never silent.
export function DefaultedBadge({ what, style }: { what: "criticality" | "required level"; style?: React.CSSProperties }) {
  const t = useT();
  const tip = what === "criticality"
    ? t("No criticality on the item or its domain — defaulted to C2. Set it in the Framework.")
    : t("No required level on this competency — defaulted to 3 (Practitioner). Set it in the Framework.");
  return <span title={tip} style={{ fontSize: 10, fontWeight: 700, color: "var(--brass-700)", background: "var(--brass-050)", border: "1px dashed var(--brass-200)", padding: "1px 6px", borderRadius: 5, marginLeft: 6, whiteSpace: "nowrap", ...style }}>{t("defaulted")}</span>;
}
