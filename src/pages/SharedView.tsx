import { useEffect, useState } from "react";
import { fmtDate, sb } from "../lib/supabase";

type Shared = { title: string; body: string; horse: string | null; breed: string | null; created_at: string; expires_at: string; images: { url: string }[] };

export function shareTokenFromHash() {
  const m = location.hash.match(/^#freigabe=([A-Za-z0-9_-]{43})$/);
  return m ? m[1] : null;
}

/** Öffentliche Ansicht eines Freigabelinks, z. B. für Tierarzt oder Hufschmied. Kein Konto nötig. */
export default function SharedView({ token }: { token: string }) {
  const [data, setData] = useState<Shared | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [big, setBig] = useState<string | null>(null);
  useEffect(() => {
    document.title = "Hufbuch · Freigabe";
    sb.functions.invoke("freigabe", { body: { token } }).then(async ({ data, error }) => {
      if (error) {
        let msg = "Die Freigabe konnte nicht geladen werden.";
        try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* egal */ }
        setErr(msg);
      } else setData(data as Shared);
    });
  }, [token]);

  return (
    <div className="shared">
      <header className="shared-head">
        <span className="shared-brand">Hufbuch</span>
        <span className="shared-sub">Freigabe</span>
      </header>
      <main className="page">
        {!data && !err && <div className="busy"><div className="spinner" />Wird geladen …</div>}
        {err && <div className="card"><h1>Link nicht verfügbar</h1><p>{err}</p></div>}
        {data && (
          <>
            <div className="card hero-card shared-hero">
              {data.horse && <h3>{data.horse}{data.breed ? ` · ${data.breed}` : ""}</h3>}
              <h1>{data.title}</h1>
              <div className="small">Geteilt am {fmtDate(data.created_at)} · gültig bis {fmtDate(data.expires_at)}</div>
            </div>
            <div className="card"><p className="pre">{data.body}</p></div>
            {data.images.length > 0 && (
              <>
                <h3>Fotos ({data.images.length})</h3>
                <div className="shared-grid">
                  {data.images.map((im, i) => (
                    <button key={i} className="shared-img" onClick={() => setBig(im.url)}><img src={im.url} alt={`Foto ${i + 1}`} /></button>
                  ))}
                </div>
                <p className="muted small">Zum Vergrößern antippen. Fotos lassen sich mit langem Drücken bzw. Rechtsklick speichern.</p>
              </>
            )}
            <p className="muted small">Diese Seite wurde über die App Hufbuch freigegeben und ist nur über diesen Link erreichbar. Bitte nicht weiterleiten. Enthaltene KI-Einschätzungen sind keine Diagnose.</p>
          </>
        )}
      </main>
      {big && (
        <div className="lightbox" onClick={() => setBig(null)}>
          <img src={big} alt="" />
          <div className="lightbox-bar"><span /><button className="link" onClick={() => setBig(null)}>Schließen</button></div>
        </div>
      )}
    </div>
  );
}
