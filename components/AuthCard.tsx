// Shared shell for the public auth / onboarding cards.
export function AuthCard({ children, foot, wide }: { children: React.ReactNode; foot?: React.ReactNode; wide?: boolean }) {
  return (
    <div className="login-wrap">
      <div className="login-card" style={wide ? { width: "min(760px, calc(100vw - 32px))", maxWidth: "none" } : undefined}>
        <div className="login-brand">
          <div className="mark serif">E</div>
          <div>
            <div className="serif login-title">Edstellar</div>
            <div className="login-sub">TNA / TNI Engine</div>
          </div>
        </div>
        {children}
        {foot && <div className="login-foot">{foot}</div>}
      </div>
    </div>
  );
}
