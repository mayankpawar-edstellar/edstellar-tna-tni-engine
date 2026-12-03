"use client";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n/I18nProvider";

// Shown inside an organisation workspace when Edstellar staff opened it from the Edstellar portal.
export function StaffBar({ orgName }: { orgName: string }) {
  const router = useRouter();
  const t = useT();
  async function exit() {
    const res = await fetch("/api/platform/exit", { method: "POST" });
    const d = await res.json().catch(() => ({}));
    router.push(d.redirect || "/edstellar");
    router.refresh();
  }
  // Whole sentence translated; {org} marks where the bold organisation name goes.
  const [pre, post] = t("Edstellar view — you are working inside {org} with full admin access. Changes are logged under your name.").split("{org}");
  return (
    <div className="staffbar">
      <span>{pre}<b>{orgName}</b>{post}</span>
      <span style={{ flex: 1 }} />
      <button onClick={exit}>{t("← Back to all organisations")}</button>
    </div>
  );
}
