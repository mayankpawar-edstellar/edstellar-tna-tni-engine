import { Icon } from "@/components/Icon";
import { PageHeader } from "@/components/PageHeader";
import type { ModuleMeta } from "@/lib/modules";

// Placeholder for a module not yet built in the current phase. Uses the prototype's `.ph-page`
// pattern so the shell feels complete while the pipeline fills in.
export function ModulePlaceholder({ meta }: { meta: ModuleMeta }) {
  return (
    <>
      <PageHeader title={meta.title} subtitle={meta.subtitle} />
      <div className="ph-page">
        <div className="ic">
          <Icon name={meta.icon} size={24} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="soon">Coming soon</span>
          <span style={{ fontSize: 13, color: "var(--muted)" }}>
            This module is scaffolded and will be built in its pipeline phase.
          </span>
        </div>
        {meta.will && (
          <div className="ph-list">
            {meta.will.map((w) => (
              <div className="r" key={w}>
                <i />
                {w}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
