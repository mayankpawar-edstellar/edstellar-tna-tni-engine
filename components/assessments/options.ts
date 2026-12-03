// Other Assessments (optional stage, Organisation Setup → Cycle design). The Engine doesn't run these
// instruments itself: the cycle plans and tracks them alongside the skills survey. Client-safe data.
import { CATALOGUE, OFFER } from "@/components/services/catalogue";
import type { OtherAssessmentKind } from "@/lib/rules";
import { tx } from "@/lib/i18n/config";

export interface AssessmentOption { kind: OtherAssessmentKind; name: string; provider: string; purpose: string; tag: string }

export const STANDARD_ASSESSMENTS: AssessmentOption[] = [
  {
    kind: "MBTI", name: "MBTI (Myers-Briggs Type Indicator)", tag: tx("Personality preferences"),
    provider: tx("The Myers-Briggs Company, through a certified practitioner"),
    purpose: tx("How people prefer to take in information, make decisions and work with others. Suited to team and leadership development, not to selection or rating."),
  },
  {
    kind: "DISC", name: "DiSC", tag: tx("Behavioural style"),
    provider: tx("Wiley (Everything DiSC) or an authorised partner"),
    purpose: tx("Behavioural style across Dominance, Influence, Steadiness and Conscientiousness. Suited to communication, teamwork and manager development."),
  },
];

/** Edstellar offerings that are assessments or deliver them: shown first in the Edstellar section. */
const EDSTELLAR_ASSESSMENT_KEYS: string[] = [OFFER.talent, OFFER.tooling];

const descOf = (nm: string) => CATALOGUE.flatMap((g) => g.items).find((i) => i.nm === nm)?.desc ?? "";

export const EDSTELLAR_ASSESSMENTS: AssessmentOption[] = EDSTELLAR_ASSESSMENT_KEYS.map((nm) => ({
  kind: "EDSTELLAR", name: nm, provider: "Edstellar", purpose: descOf(nm), tag: tx("Edstellar service"),
}));

/** The rest of the Edstellar catalogue, for "More Edstellar services". */
export const EDSTELLAR_OTHER = CATALOGUE.map((g) => ({
  cat: g.cat,
  items: g.items.filter((i) => !EDSTELLAR_ASSESSMENT_KEYS.includes(i.nm) && i.nm !== OFFER.engine)
    .map((i): AssessmentOption => ({ kind: "EDSTELLAR", name: i.nm, provider: "Edstellar", purpose: i.desc, tag: g.cat })),
})).filter((g) => g.items.length > 0);

export const DEFAULT_AUDIENCE = "All employees in scope";
