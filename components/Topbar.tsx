"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { NAV_LABELS, type NavGroup } from "@/lib/constants";
import { MODULE_META } from "@/lib/modules";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import type { TFn } from "@/lib/i18n/config";

interface NotifItem { id: string; event: string; title: string; body: string; href: string; read: boolean; at: string }

function ago(iso: string, t: TFn, tag: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return t("just now");
  if (s < 3600) return t("{n}m ago", { n: Math.floor(s / 60) });
  if (s < 86400) return t("{n}h ago", { n: Math.floor(s / 3600) });
  if (s < 86400 * 7) return t("{n}d ago", { n: Math.floor(s / 86400) });
  return new Date(iso).toLocaleDateString(tag, { day: "numeric", month: "short" });
}

// Header (BRD v2.1 §11): organisation name, current screen, active cycle, signed-in user; a screen
// search limited to the user's own role menu; and the notification centre (bell).
export function Topbar({
  user,
  org,
  nav,
}: {
  user: { name: string; role: string; roleLabel: string };
  org: { name: string; cycle: string; fw: string; status: string } | null;
  nav: NavGroup[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useT();
  const tag = useIntlTag();
  const view = pathname.replace(/^\//, "").split("/")[0];
  const label = t(NAV_LABELS[view] ?? MODULE_META[view]?.title ?? "—");
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  // --- Header search: screens in the user's OWN menu only, up to 8, with group label ---
  const [q, setQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const needle = q.trim().toLowerCase();
  const hits = needle
    ? nav.flatMap((g) => g.items.filter((i) => t(i.label).toLowerCase().includes(needle) || i.label.toLowerCase().includes(needle)).map((i) => ({ ...i, grp: g.grp }))).slice(0, 8)
    : [];
  function go(id: string) {
    setQ("");
    setSearchOpen(false);
    router.push("/" + id);
  }

  // --- Notification centre ---
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotifItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications?limit=30", { cache: "no-store" });
      if (!res.ok) return;
      const d = (await res.json()) as { unread: number; items: NotifItem[] };
      setItems(d.items);
      setUnread(d.unread);
      setLoaded(true);
    } catch { /* offline / signed out — keep the last state */ }
  }, []);

  useEffect(() => {
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => { load(); }, [pathname, load]); // on mount + on navigation, so events raised by the last action show up

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (bellRef.current && !bellRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  async function markRead(body: { id?: string; all?: boolean }) {
    const res = await fetch("/api/notifications/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return;
    const d = (await res.json()) as { unread: number };
    setUnread(d.unread);
    setItems((xs) => xs.map((n) => (body.all || n.id === body.id ? { ...n, read: true } : n)));
  }

  function openItem(n: NotifItem) {
    if (!n.read) markRead({ id: n.id });
    setOpen(false);
    router.push(n.href);
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="topbar">
      <div className="crumb">
        <span>{org ? org.name : t("No cycle yet")}</span>
        <Icon name="chevron" size={14} />
        <b>{label}</b>
      </div>
      <div className="top-right">
        <div className="tsearch">
          <div className="search">
            <Icon name="search" size={15} />
            <input
              placeholder={t("Search screens")}
              aria-label={t("Search screens")}
              value={q}
              onChange={(e) => { setQ(e.target.value); setSearchOpen(true); }}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 120)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && hits[0]) go(hits[0].id);
                if (e.key === "Escape") { setQ(""); setSearchOpen(false); }
              }}
            />
          </div>
          {searchOpen && needle && (
            <div className="searchdrop">
              {hits.length ? hits.map((h) => (
                <div key={h.id} className="si" onMouseDown={(e) => { e.preventDefault(); go(h.id); }}>
                  <Icon name={h.icon} size={14} />{t(h.label)}<span className="g">{t(h.grp)}</span>
                </div>
              )) : <div className="none">{t("No screen matches")}</div>}
            </div>
          )}
        </div>
        {org && (
          <span className="chip" title={`${t("Active cycle")}: ${org.cycle} · ${t("Framework")} ${org.fw}`}>
            <span className="d" />
            {org.cycle} · {t("Framework")} {org.fw}
          </span>
        )}
        <div ref={bellRef} style={{ position: "relative" }}>
          <button className="iconbtn" title={t("Notifications")} aria-label={unread ? t("Notifications ({n} unread)", { n: unread }) : t("Notifications")} onClick={() => { setOpen((o) => !o); if (!open) load(); }} style={{ position: "relative" }}>
            <Icon name="bell" size={16} />
            {unread > 0 && (
              <span style={{ position: "absolute", top: -5, right: -6, minWidth: 17, height: 17, padding: "0 4px", borderRadius: 9, background: "var(--g-hi)", color: "#fff", fontSize: 10, fontWeight: 700, display: "grid", placeItems: "center", lineHeight: 1 }}>
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </button>
          {open && (
            <div className="searchdrop" style={{ left: "auto", right: 0, width: 360, maxHeight: 440, padding: 0 }} role="dialog" aria-label={t("Notifications")}>
              <div style={{ display: "flex", alignItems: "center", padding: "10px 12px", borderBottom: "1px solid var(--line)" }}>
                <b style={{ fontSize: 13 }}>{t("Notifications")}</b>
                <span style={{ fontSize: 11.5, color: "var(--muted)", marginLeft: 8 }}>{t("{n} unread", { n: unread })}</span>
                {unread > 0 && <button className="btn ghost" style={{ marginLeft: "auto", padding: "4px 10px", fontSize: 11.5 }} onClick={() => markRead({ all: true })}>{t("Mark all read")}</button>}
              </div>
              {!loaded ? <div className="none">{t("Loading…")}</div>
                : items.length === 0 ? <div className="none">{t("No notifications yet.")}</div>
                : items.map((n) => (
                  <div key={n.id} className="si" style={{ alignItems: "flex-start", borderRadius: 0, borderBottom: "1px solid var(--line-2)", background: n.read ? undefined : "var(--pine-050)" }} onClick={() => openItem(n)}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", marginTop: 5, flex: "0 0 7px", background: n.read ? "transparent" : "var(--brass)" }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: n.read ? 500 : 700, color: "var(--ink)" }}>{t(n.title)}</div>
                      {n.body && <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2, whiteSpace: "normal" }}>{n.body}</div>}
                      <div style={{ fontSize: 10.5, color: "var(--muted-2)", marginTop: 3 }}>{ago(n.at, t, tag)}</div>
                    </div>
                    {!n.read && (
                      <button className="btn ghost" title={t("Mark read")} style={{ padding: "2px 7px", fontSize: 10.5 }} onClick={(e) => { e.stopPropagation(); markRead({ id: n.id }); }}>
                        {t("Mark read")}
                      </button>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
        <LanguageSwitcher compact />
        <div className="usermenu">
          <div className="who">
            <div className="nm">{user.name}</div>
            <div className="rl">{t(user.roleLabel)}</div>
          </div>
          <div className="ava" title={user.name}>{initials}</div>
          <button className="iconbtn" title={t("How AI is used in this tool")} aria-label={t("How AI is used in this tool")} onClick={() => router.push("/ai-notice")}>
            <Icon name="cpu" size={16} />
          </button>
          <button className="iconbtn" title={t("Sign out")} aria-label={t("Sign out")} onClick={logout}>
            <Icon name="logout" size={16} />
          </button>
        </div>
      </div>
    </header>
  );
}
