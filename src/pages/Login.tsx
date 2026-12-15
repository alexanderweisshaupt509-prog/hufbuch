import { FormEvent, useState } from "react";
import { sb } from "../lib/supabase";

export default function Login() {
  const [mode, setMode] = useState<"login" | "signup" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null); setMsg(null);
    const redirect = location.origin + location.pathname;
    try {
      if (mode === "login") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === "signup") {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
        if (error) throw error;
        if (!data.session) setMsg("Fast geschafft: Bitte bestätige die E-Mail, die wir dir geschickt haben. Danach hier anmelden.");
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirect });
        if (error) throw error;
        setMsg("Wenn die Adresse bekannt ist, kommt gleich eine E-Mail zum Zurücksetzen.");
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(m === "Invalid login credentials" ? "E-Mail oder Passwort stimmt nicht." : m);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <img src={import.meta.env.BASE_URL + "icon-192.png"} alt="" className="login-logo" />
      <h1>Hufbuch</h1>
      <p className="muted">Training, Tagebuch und Gesundheit für Pferd und Pony</p>
      <form onSubmit={submit} className="card">
        <label className="field">
          <span className="field-label">E-Mail</span>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== "reset" && (
          <label className="field">
            <span className="field-label">Passwort</span>
            <input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        {err && <div className="error">{err}</div>}
        {msg && <div className="note">{msg}</div>}
        <button className="btn" disabled={busy}>
          {mode === "login" ? "Anmelden" : mode === "signup" ? "Konto anlegen" : "Link senden"}
        </button>
      </form>
      <div className="login-links">
        {mode !== "login" && <button className="link" onClick={() => setMode("login")}>Zur Anmeldung</button>}
        {mode !== "signup" && <button className="link" onClick={() => setMode("signup")}>Neues Konto</button>}
        {mode !== "reset" && <button className="link" onClick={() => setMode("reset")}>Passwort vergessen</button>}
      </div>
    </div>
  );
}
