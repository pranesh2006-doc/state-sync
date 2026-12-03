import { useState } from "react";
import { authManager } from "../auth/AuthManager";
import { ErrorBanner } from "../components/UiKit";

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [reg, setReg] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await authManager.login(email, password, displayName, reg);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <form className="auth card" onSubmit={submit}>
        <div className="row" style={{ marginBottom: "0.75rem" }}>
          <div className="brand-mark">SS</div>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.2rem" }}>StateSync</h1>
            <div className="brand-sub">Local-first workflow state recovery</div>
          </div>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          {reg
            ? "Create an account to synchronize workflow sessions across browsers and devices."
            : "Sign in to resume your cloud-synced sessions or flush local offline operations."}
        </p>

        {err && <ErrorBanner message={err} />}

        <label>
          Email
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required autoComplete="email" />
        </label>
        <label style={{ marginTop: "0.75rem" }}>
          Password
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            required
            minLength={8}
            autoComplete={reg ? "new-password" : "current-password"}
          />
        </label>
        {reg && (
          <label style={{ marginTop: "0.75rem" }}>
            Display name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
          </label>
        )}
        <div className="row" style={{ marginTop: "1.15rem" }}>
          <button type="submit" disabled={busy} style={{ flex: 1 }}>
            {busy ? "Please wait…" : reg ? "Create account" : "Log in"}
          </button>
          <button type="button" className="ghost" onClick={() => setReg(!reg)}>
            {reg ? "Have an account" : "Register"}
          </button>
        </div>
      </form>
    </div>
  );
}
