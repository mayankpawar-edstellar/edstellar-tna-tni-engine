import { prisma } from "@/lib/db/prisma";
import { isConfigured, activeModel } from "@/lib/ai/provider";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";

const AI_STEPS = [
  { step: "JD parsing", used: "Framework", conf: "High" },
  { step: "Skill canonicalisation", used: "Framework · Data Import", conf: "High" },
  { step: "Focus-group synthesis", used: "Focus Groups", conf: "Medium" },
  { step: "Deduplication", used: "TNI", conf: "High" },
  { step: "Learning-path generation", used: "Learning Paths", conf: "Medium" },
  { step: "Report narrative", used: "TNA Report", conf: "Medium" },
];

export async function AiView() {
  const configured = isConfigured();
  const model = activeModel();
  const audit = await prisma.activityLog.findMany({
    where: { OR: [{ action: { contains: "AI" } }, { action: { contains: "narrative" } }, { action: { contains: "synthesised" } }, { action: { contains: "learning path" } }] },
    orderBy: { createdAt: "desc" }, take: 12,
  });

  return (
    <>
      <PageHeader title="AI & Deployment" subtitle="Where the model runs and how AI is used. Every AI output is a draft a human acts on — behind a human-confirmation gate." />

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        {[
          ["Standard", "External Claude API, PII handled at the boundary"],
          ["Private AI", "Claude in the client cloud (Bedrock / Vertex)"],
          ["Air-gapped", "Self-hosted model, lower quality on fuzzy tasks"],
          ["No-AI", "AI disabled end to end; every step manual"],
        ].map(([m, d], i) => (
          <div key={m} className={`modecard ${i === 0 ? "on" : ""}`}><h4>{m}</h4><p>{d}</p></div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>Current deployment</h3><span className={`chip ${configured ? "brass" : ""}`}>{configured ? "AI on · Standard" : "AI off"}</span></div>
        <div className="modedetail">
          <span className="k">Provider</span><span>Anthropic Claude API ({model})</span>
          <span className="k">Status</span><span>{configured ? "Configured — ANTHROPIC_API_KEY present" : "Not configured — set ANTHROPIC_API_KEY in .env.local to enable AI features"}</span>
          <span className="k">Data boundary</span><span>Prompts leave to the Claude API; the rest of the app works even with AI off</span>
          <span className="k">Human-in-the-loop</span><span>Every AI output is a reviewable draft (framework flags, FGD themes, narrative, paths)</span>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>Per-step AI use</h3><span className="chip">human confirmation on every step</span></div>
        {AI_STEPS.map((s) => (
          <div className="aistep" key={s.step}>
            <div style={{ flex: 1 }}><div className="nm">{s.step}</div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>Used in {s.used}</div></div>
            <span className={`confdot ${s.conf}`} style={{ fontSize: 11, fontWeight: 700 }}>{s.conf} confidence</span>
            <div className="control3"><span className={s.conf === "High" ? "a" : ""}>{s.conf === "High" ? "Accept" : "Modify"}</span></div>
          </div>
        ))}
        <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>Lower-confidence steps default to &ldquo;Always modify&rdquo; so a human reviews them.</div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 10 }}>AI audit trail</h3>
        {audit.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>No AI actions logged yet.</p> :
          audit.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "7px 0", borderBottom: "1px solid var(--line-2)", fontSize: 12.5 }}>
              <Icon name="cpu" size={14} style={{ color: "var(--brass)" }} />
              <span style={{ flex: 1 }}>{a.action}</span>
              <span style={{ color: "var(--muted-2)", fontSize: 11.5 }}>{a.actorName} · {a.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
            </div>
          ))}
      </div>
    </>
  );
}
