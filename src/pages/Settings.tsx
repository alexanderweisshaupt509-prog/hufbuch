import { useEffect, useState } from "react";
import { Horse, sb } from "../lib/supabase";
import { ErrorBox, Field, Img, Sheet } from "../components/ui";
import HorseForm from "./HorseForm";

export default function Settings({ horses, current, onClose, onSelect, reload }: {
  horses: Horse[]; current: Horse; onClose: () => void; onSelect: (id: string) => void; reload: () => void;
}) {
  const [edit, setEdit] = useState<Horse | "new" | null>(null);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [email, setEmail] = useState<string>("");
  useEffect(() => { sb.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? "")); }, []);

  async function changePw() {
    setErr(null); setMsg(null);
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) setErr(error.message); else { setMsg("Passwort geändert."); setPw(""); }
  }

  return (
    <>
      <Sheet title="Einstellungen" onClose={onClose}>
        <h3>Tiere</h3>
        {horses.map((h) => (
          <div key={h.id} className={`horse-row ${h.id === current.id ? "on" : ""}`}>
            <button className="horse-pick" onClick={() => { onSelect(h.id); onClose(); }}>
              <Img path={h.photo_path} className="avatar" />
              <span><strong>{h.name}</strong><br /><span className="muted small">{h.breed ?? ""}</span></span>
            </button>
            <button className="link" onClick={() => setEdit(h)}>Bearbeiten</button>
          </div>
        ))}
        <button className="btn secondary" onClick={() => setEdit("new")}>＋ Weiteres Tier</button>

        <h3>Auf dem iPhone installieren</h3>
        <p className="muted small">In Safari unten auf „Teilen“ tippen, dann „Zum Home-Bildschirm“. Danach startet das Hufbuch wie eine App, auch mit mobilen Daten.</p>

        <h3>Konto</h3>
        <p className="muted small">Angemeldet als {email}</p>
        <Field label="Neues Passwort"><input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <button className="btn secondary" disabled={pw.length < 8} onClick={changePw}>Passwort ändern</button>
        {msg && <div className="note">{msg}</div>}
        <ErrorBox error={err} />
        <button className="btn danger-btn" onClick={() => sb.auth.signOut()}>Abmelden</button>
        <p className="muted small center">Hufbuch · Version {__APP_VERSION__}</p>
      </Sheet>
      {edit && (
        <HorseForm
          horse={edit === "new" ? undefined : edit}
          onClose={() => setEdit(null)}
          onSaved={(h) => { reload(); if (edit === "new") onSelect(h.id); }}
        />
      )}
    </>
  );
}
