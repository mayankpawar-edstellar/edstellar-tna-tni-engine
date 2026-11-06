// Notification deep links (BRD v2.1 §11 notification centre). A notification's `link` is an in-app
// view id (+ optional query) written by whichever module raised it — usually an admin view id.
// Here it is resolved to the equivalent screen in the RECIPIENT's own portal and menu, falling back
// to their portal home, so a bell click never leaves the viewer's scope. Pure / client-safe.
import { ROLE_META, viewsForRole, homeForRole, type Portal, type Role } from "@/lib/constants";

// Equivalent screens across portals: [admin, department, manager, employee].
const EQUIV: [string, string, string, string][] = [
  ["dashboard", "dh_home", "mgr_home", "me_survey"],
  ["survey", "dh_assess", "mgr_assess", "me_survey"],
  ["gaps", "dh_gaps", "mgr_gaps", "me_gaps"],
  ["idp", "dh_plans", "mgr_plans", "me_plan"],
  ["paths", "dh_paths", "mgr_paths", "me_path"],
  ["calibration", "dh_calibration", "mgr_assess", "me_gaps"],
];
const COL: Record<Portal, number> = { admin: 0, department: 1, manager: 2, employee: 3 };

/** Build a link string for notify({ link }) — a view id plus optional query params. */
export function viewLink(view: string, query?: Record<string, string | undefined | null>): string {
  const q = query ? Object.entries(query).filter(([, v]) => v != null && v !== "") : [];
  return q.length ? `${view}?${q.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&")}` : view;
}

/** Resolve a stored notification link to an href inside the recipient's own portal. */
export function resolveNotificationHref(link: string | null | undefined, role: Role): string {
  const allowed = viewsForRole(role);
  const home = "/" + homeForRole(role);
  if (!link) return home;
  const clean = link.replace(/^\/+/, "");
  const [rawView, query = ""] = clean.split("?");
  const view = rawView.split("/")[0];
  const qs = query ? `?${query}` : "";
  if (allowed.has(view)) return `/${view}${qs}`;
  const row = EQUIV.find((r) => r.includes(view));
  if (row) {
    const target = row[COL[ROLE_META[role].portal]];
    if (allowed.has(target)) return `/${target}${qs}`;
  }
  return home;
}
