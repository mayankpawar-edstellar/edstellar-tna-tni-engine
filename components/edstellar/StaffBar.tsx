"use client";
import { useRouter } from "next/navigation";

// Shown inside an organisation workspace when Edstellar staff opened it from the Edstellar portal.
export function StaffBar({ orgName }: { orgName: string }) {
  const router = useRouter();
  async function exit() {
    const res = await fetch("/api/platform/exit", { method: "POST" });
    const d = await res.json().catch(() => ({}));
    router.push(d.redirect || "/edstellar");
    router.refresh();
  }
  return (
    <div className="staffbar">
      <span>Edstellar view — you are working inside <b>{orgName}</b> with full admin access. Changes are logged under your name.</span>
      <span style={{ flex: 1 }} />
      <button onClick={exit}>← Back to all organisations</button>
    </div>
  );
}
