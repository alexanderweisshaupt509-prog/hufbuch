import { useEffect, useMemo, useState } from "react";
import { Horse } from "../lib/supabase";
import { canShareFiles, createShare, ShareDays, useShareFiles, waLink } from "../lib/share";
import { ErrorBox, Img, Sheet } from "./ui";

/**
 * Einen Eintrag an Tierarzt oder Hufschmied schicken.
 * 1) Direkt: iOS-Teilen-Menü mit Fotos und Text (WhatsApp, Mail, AirDrop …).
 * 2) Freigabelink: zeitlich begrenzt, nicht erratbar, jederzeit beendbar.
 */
export default function ShareSheet({ horse, title, text, paths, onClose }: {
  horse: Horse; title: string; text: string; paths: string[]; onClose: () => void;
}) {
  const [msg, setMsg] = useState(text);
  const [sel, setSel] = useState<string[]>(() => paths.slice(0, 10));
  const [days, setDays] = useState<ShareDays>(7);
  const [link, setLink] = useState<{ url: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const prep = useShareFiles(paths);
  const files = useMemo(() => sel.map((p) => prep.files[p]).filter(Boolean), [sel, prep.files]);
  const online = navigator.onLine;
  const pathKey = paths.join("|");
  // Fotos kommen manchmal erst nach dem Öffnen an: dann alle (max. 10) vorauswählen.
  useEffect(() => { setSel(paths.slice(0, 10)); setLink(null); }, [pathKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (p: string) => { setSel(sel.includes(p) ? sel.filter((x) => x !== p) : [...sel, p]); setLink(null); };

  async function shareDirect() {
    setErr(null);
    try {
      if (files.length && canShareFiles(files)) await navigator.share({ files, text: msg, title });
      else if (navigator.share) await navigator.share({ text: msg, title });
      else window.open(waLink(msg), "_blank", "noopener");
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setErr("Teilen hat nicht geklappt. Du kannst den Text kopieren und die Fotos aus der Mediathek anhängen.");
    }
  }
  async function copy(what: string, label: string) {
    try { await navigator.clipboard.writeText(what); setCopied(label); setTimeout(() => setCopied(null), 2500); }
    catch { setErr("Kopieren wird hier nicht unterstützt."); }
  }
  async function makeLink() {
    setBusy(true); setErr(null);
    try { setLink(await createShare({ horseId: horse.id, title, body: msg, paths: sel, days })); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  const until = link ? new Date(link.expires_at).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  const linkText = link ? `${msg.length > 1200 ? msg.slice(0, 1200) + " …" : msg}\n\nFotos und Details: ${link.url}\n(gültig bis ${until})` : "";

  return (
    <Sheet title="Teilen" onClose={onClose}>
      <label className="field">
        <span className="field-label">Nachricht</span>
        <textarea rows={8} value={msg} onChange={(e) => { setMsg(e.target.value); setLink(null); }} />
        <span className="hint">Prüf kurz, was rausgeht. Du kannst alles ändern.</span>
      </label>

      {paths.length > 0 && (
        <>
          <h3>Fotos ({sel.length} von {paths.length})</h3>
          <div className="share-photos">
            {paths.map((p) => (
              <button key={p} type="button" className={`share-photo ${sel.includes(p) ? "on" : ""}`} onClick={() => toggle(p)} aria-pressed={sel.includes(p)}>
                <Img path={p} />
                <span className="share-check">{sel.includes(p) ? "✓" : ""}</span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="card share-card">
        <h3>Direkt senden</h3>
        <p className="small muted">Öffnet das Teilen-Menü des iPhones. Dort WhatsApp, Mail oder Nachrichten wählen und den Tierarzt oder Hufschmied aussuchen.</p>
        <button className="btn" disabled={!prep.ready && sel.length > 0} onClick={shareDirect}>
          {!prep.ready && sel.length > 0 ? "Fotos werden vorbereitet …" : sel.length ? `Mit ${sel.length} ${sel.length === 1 ? "Foto" : "Fotos"} teilen` : "Text teilen"}
        </button>
        <button className="link small" onClick={() => copy(msg, "text")}>{copied === "text" ? "✓ Text kopiert" : "Text kopieren"}</button>
        {sel.length > 0 && <p className="hint">Tipp: WhatsApp übernimmt den Text zu Fotos nicht immer. Dann einfach „Text kopieren“ und in den Chat einfügen.</p>}
        {prep.error && <div className="warn small">{prep.error}</div>}
      </div>

      <div className="card share-card">
        <h3>Freigabelink</h3>
        <p className="small muted">Ein Link für WhatsApp oder Mail. Wer ihn hat, sieht diese Nachricht und die gewählten Fotos im Browser, ohne Konto. Er ist nicht erratbar, läuft automatisch ab und lässt sich jederzeit beenden.</p>
        {!link ? (
          <>
            <div className="chips">
              {([1, 7, 30] as ShareDays[]).map((d) => (
                <button key={d} type="button" className={`chip ${days === d ? "on" : ""}`} onClick={() => setDays(d)}>{d === 1 ? "1 Tag" : `${d} Tage`}</button>
              ))}
            </div>
            <button className="btn secondary" disabled={busy || !online} onClick={makeLink}>{!online ? "Link braucht Netz" : busy ? "Wird erstellt …" : "Link erstellen"}</button>
          </>
        ) : (
          <>
            <input className="share-url" readOnly value={link.url} onFocus={(e) => e.target.select()} />
            <div className="share-actions">
              <a className="btn wa" href={waLink(linkText)} target="_blank" rel="noopener noreferrer">Per WhatsApp senden</a>
              {"share" in navigator && <button className="btn secondary" onClick={() => navigator.share({ text: linkText }).catch(() => {})}>Teilen …</button>}
              <button className="btn secondary" onClick={() => copy(link.url, "link")}>{copied === "link" ? "✓ Kopiert" : "Link kopieren"}</button>
            </div>
            <p className="hint">Gültig bis {until}. Beenden kannst du ihn unter Einstellungen → Freigabelinks.</p>
          </>
        )}
      </div>
      <ErrorBox error={err} />
      <p className="muted small">Gesundheitsdaten von {horse.name} nur an Menschen schicken, die sie brauchen.</p>
    </Sheet>
  );
}
