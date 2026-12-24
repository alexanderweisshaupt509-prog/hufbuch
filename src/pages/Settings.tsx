import { useEffect, useState } from "react";
import { clearUrlCache, fmtDate, Horse, sb, useData } from "../lib/supabase";
import { loadShares, revokeShare } from "../lib/share";
import { clearQueue, pendingJobs } from "../lib/offline";
import { immichStatus, syncImmich } from "../lib/immich";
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

  async function logout() {
    const waiting = (await pendingJobs()).length;
    if (waiting && !confirm(`${waiting} Einträge sind noch nicht übertragen und gehen beim Abmelden verloren. Trotzdem abmelden?`)) return;
    await sb.auth.signOut();
    // Offline-Kopien der Daten und Fotos vom Gerät entfernen
    await clearQueue();
    clearUrlCache();
    if ("caches" in window) for (const k of await caches.keys()) if (k.startsWith("hufbuch-")) await caches.delete(k);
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

        <SharesList horses={horses} />

        <PhotoStorage />

        <h3>Konto</h3>
        <p className="muted small">Angemeldet als {email}</p>
        <Field label="Neues Passwort"><input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <button className="btn secondary" disabled={pw.length < 8} onClick={changePw}>Passwort ändern</button>
        {msg && <div className="note">{msg}</div>}
        <ErrorBox error={err} />
        <button className="btn danger-btn" onClick={logout}>Abmelden</button>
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

function PhotoStorage() {
  const st = useData(immichStatus, []);
  const [busy, setBusy] = useState(false);
  const s = st.data;
  const n = (x: number) => `${x} ${x === 1 ? "Foto" : "Fotos"}`;
  async function now() {
    setBusy(true);
    await syncImmich();
    setBusy(false);
    st.reload();
  }
  return (
    <>
      <h3>Fotoablage</h3>
      {!s && <p className="muted small">{st.error ? "Der Stand der Fotoablage ist gerade nicht abrufbar." : "Wird geprüft …"}</p>}
      {s && !s.configured && <p className="muted small">Immich ist noch nicht verbunden. Fotos liegen im geschützten Speicher der App.</p>}
      {s?.configured && (
        <>
          <p className="muted small">
            {n(s.stored)} in Immich, Album „Hufbuch“.
            {s.waiting > 0 && ` ${n(s.waiting)} ${s.waiting === 1 ? "wartet" : "warten"} noch auf die Übertragung und ${s.waiting === 1 ? "ist" : "sind"} so lange im geschützten Speicher der App sicher.`}
          </p>
          {s.problem && <div className="note">{s.problem}</div>}
          {s.waiting > 0 && <button className="btn secondary" disabled={busy} onClick={now}>{busy ? "Überträgt …" : "Jetzt übertragen"}</button>}
        </>
      )}
    </>
  );
}

function SharesList({ horses }: { horses: Horse[] }) {
  const list = useData(loadShares, []);
  const [showOld, setShowOld] = useState(false);
  const now = Date.now();
  const active = (list.data ?? []).filter((s) => !s.revoked_at && new Date(s.expires_at).getTime() > now);
  const old = (list.data ?? []).filter((s) => !active.includes(s));
  const name = (id: string) => horses.find((h) => h.id === id)?.name ?? "";
  return (
    <>
      <h3>Freigabelinks</h3>
      {list.error && <div className="muted small">Ohne Netz nicht verfügbar.</div>}
      {!list.error && active.length === 0 && <p className="muted small">Keine aktiven Links. Teilen geht bei Huf-Checks, Hufpflege, Tierarzt-Einträgen, im Tagebuch und im Huf-Vergleich.</p>}
      {active.map((s) => (
        <div key={s.id} className="due-row share-row">
          <span><strong>{s.title}</strong><br /><span className="muted small">{name(s.horse_id)} · bis {fmtDate(s.expires_at)} · {s.views === 0 ? "noch nicht geöffnet" : `${s.views}× geöffnet, zuletzt ${fmtDate(s.last_viewed_at)}`}</span></span>
          <button className="link danger small" onClick={async () => { if (confirm("Link beenden? Er funktioniert danach sofort nicht mehr.")) { await revokeShare(s.id); list.reload(); } }}>Beenden</button>
        </div>
      ))}
      {old.length > 0 && <button className="link small" onClick={() => setShowOld(!showOld)}>{showOld ? "Abgelaufene ausblenden" : `${old.length} abgelaufene oder beendete anzeigen`}</button>}
      {showOld && old.map((s) => (
        <div key={s.id} className="due-row dim"><span>{s.title}<br /><span className="muted small">{s.revoked_at ? `beendet ${fmtDate(s.revoked_at)}` : `abgelaufen ${fmtDate(s.expires_at)}`} · {s.views}× geöffnet</span></span></div>
      ))}
    </>
  );
}
