import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";

// Shared shell for the public auth / onboarding cards. The language picker sits top-right in the
// brand row so people can switch language before (and right after) signing in.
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
          <div style={{ marginLeft: "auto", alignSelf: "flex-start" }}><LanguageSwitcher compact /></div>
        </div>
        {children}
        {foot && <div className="login-foot">{foot}</div>}
      </div>
    </div>
  );
}
