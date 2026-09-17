// Line-icon set ported verbatim from the approved prototype (24×24, currentColor stroke).
import React from "react";

const P = {
  stroke: "currentColor",
  strokeWidth: 1.8,
  fill: "none",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

// Each icon is a function returning its inner SVG nodes, so we keep the exact prototype paths.
const ICONS: Record<string, React.ReactNode> = {
  dashboard: (<><rect x="3" y="3" width="7" height="9" rx="1" {...P} /><rect x="14" y="3" width="7" height="5" rx="1" {...P} /><rect x="14" y="12" width="7" height="9" rx="1" {...P} /><rect x="3" y="16" width="7" height="5" rx="1" {...P} /></>),
  building: (<><rect x="4" y="3" width="16" height="18" rx="1" {...P} /><path d="M9 8h.01M15 8h.01M9 12h.01M15 12h.01M9 16h.01M15 16h.01" {...P} /></>),
  upload: (<path d="M12 15V3M8 7l4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" {...P} />),
  layers: (<path d="M12 3l9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5" {...P} />),
  clipboard: (<><rect x="6" y="4" width="12" height="17" rx="2" {...P} /><path d="M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1M9 10h6M9 14h6" {...P} /></>),
  messages: (<path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5z" {...P} />),
  target: (<><circle cx="12" cy="12" r="9" {...P} /><circle cx="12" cy="12" r="5" {...P} /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /></>),
  list: (<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" {...P} />),
  users: (<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" {...P} />),
  grad: (<path d="M22 10L12 5 2 10l10 5 10-5zM6 12v5c0 1 2.7 2.5 6 2.5s6-1.5 6-2.5v-5" {...P} />),
  route: (<><circle cx="6" cy="19" r="2.4" {...P} /><circle cx="18" cy="5" r="2.4" {...P} /><path d="M8.4 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.6" {...P} /></>),
  calendar: (<><rect x="3" y="4" width="18" height="17" rx="2" {...P} /><path d="M3 9h18M8 2v4M16 2v4" {...P} /></>),
  file: (<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zM14 3v5h5M9 13h6M9 17h6" {...P} />),
  cpu: (<><rect x="6" y="6" width="12" height="12" rx="2" {...P} /><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" {...P} /></>),
  chevron: (<path d="M9 18l6-6-6-6" {...P} />),
  search: (<><circle cx="11" cy="11" r="7" {...P} /><path d="M21 21l-4-4" {...P} /></>),
  bell: (<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" {...P} />),
  sliders: (<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" {...P} />),
  logout: (<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" {...P} />),
  check: (<path d="M20 6L9 17l-5-5" {...P} />),
  plus: (<path d="M12 5v14M5 12h14" {...P} />),
};

export function Icon({ name, size = 16, className, style }: { name: string; size?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={style} aria-hidden="true">
      {ICONS[name] || null}
    </svg>
  );
}

export const ICON_NAMES = Object.keys(ICONS);
