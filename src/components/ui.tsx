import { ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { forgetUrls, Media, must, removePhotos, sb, useData, useSignedUrl, fmtDate, refreshAll } from "../lib/supabase";

/**
 * Fenster von unten. Unten steht immer ein Knopf zum Verlassen: „Abbrechen“, wenn es etwas zu speichern
 * oder zu starten gibt (footer), sonst „Schließen“. Oben rechts zusätzlich ein ✕.
 */
export function Sheet({ title, onClose, children, footer, closeLabel = footer ? "Abbrechen" : "Schließen" }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; closeLabel?: string;
}) {
  const backdrop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = before; };
  }, []);
  // Safari schiebt bei offener Tastatur feste Elemente aus dem Bild. Deshalb das Fenster an den
  // wirklich sichtbaren Bereich anpassen, damit Kopf- und Fußzeile immer erreichbar bleiben.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      const el = backdrop.current;
      if (!el) return;
      // Nur bei offener Tastatur eingreifen: Danach meldet iOS teils noch eine alte Verschiebung.
      const keyboard = vv.scale <= 1.01 && vv.height < document.documentElement.clientHeight - 100;
      el.style.top = keyboard ? `${vv.offsetTop}px` : "";
      el.style.height = keyboard ? `${vv.height}px` : "";
    };
    fit();
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);
  // Direkt an <body>: In einer antippbaren Karte (transform bei :active) säße das Fenster sonst in der Karte fest.
  return createPortal(
    <div ref={backdrop} className="sheet-backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="sheet-head">
          <strong>{title}</strong>
          <button type="button" className="sheet-x" onClick={onClose} aria-label={`${title} schließen`}>✕</button>
        </div>
        <div className="sheet-body">{children}</div>
        <div className="sheet-foot">
          <button type="button" className="btn secondary" onClick={onClose}>{closeLabel}</button>
          {footer}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** false, sobald die Komponente geschlossen wurde. Für Abläufe, die nach „Abbrechen“ noch zu Ende laufen. */
export function useAlive() {
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return alive;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stars({ value, onChange, max = 5 }: { value: number | null; onChange?: (v: number) => void; max?: number }) {
  return (
    <span className="stars" aria-label={`${value ?? 0} von ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <button key={i} type="button" disabled={!onChange} className={(value ?? 0) > i ? "on" : ""} onClick={() => onChange?.(i + 1)}>★</button>
      ))}
    </span>
  );
}

export function ErrorBox({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return <div className="error">{error}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Img({ path, alt = "", className, onClick, onLoad, onFail }: {
  path: string | null | undefined; alt?: string; className?: string; onClick?: () => void;
  onLoad?: (img: HTMLImageElement) => void; onFail?: () => void;
}) {
  const [failed, setFailed] = useState(0);
  const url = useSignedUrl(path, failed);
  useEffect(() => setFailed(0), [path]);
  // Einmal mit frischem Link versuchen: Das Foto kann inzwischen nach Immich umgezogen sein.
  const onError = () => { if (path && !failed) forgetUrls([path]); if (failed) onFail?.(); setFailed((n) => Math.min(n + 1, 2)); };
  if (!url || failed > 1) return <div className={`img-ph ${className ?? ""}`} onClick={onClick} />;
  return <img src={url} alt={alt} className={className} loading="lazy" crossOrigin="anonymous" onClick={onClick} onLoad={(e) => onLoad?.(e.currentTarget)} onError={onError} />;
}

/** Dateiauswahl: auf dem iPhone bietet das Fotomediathek, Kamera und Dateien an. */
export function FilePick({ label, accept = "image/*", multiple = true, capture, onFiles, className = "btn secondary" }: {
  label: string; accept?: string; multiple?: boolean; capture?: boolean; onFiles: (f: File[]) => void; className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current?.click()}>{label}</button>
      <input
        ref={ref} type="file" accept={accept} multiple={multiple} hidden
        {...(capture ? { capture: "environment" } : {})}
        onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; if (f.length) onFiles(f); }}
      />
    </>
  );
}

/** Ausgewählte, noch nicht hochgeladene Fotos als Vorschau. */
export function PendingPhotos({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f));
    setUrls(u);
    return () => u.forEach(URL.revokeObjectURL);
  }, [files]);
  if (!files.length) return null;
  return (
    <div className="thumbs">
      {urls.map((u, i) => (
        <div key={u} className="thumb">
          <img src={u} alt="" />
          <button type="button" className="thumb-x" onClick={() => onRemove(i)} aria-label="Entfernen">×</button>
        </div>
      ))}
    </div>
  );
}

export function Lightbox({ media, onClose }: { media: Media; onClose: () => void }) {
  const url = useSignedUrl(media.path);
  const [busy, setBusy] = useState(false);
  async function del() {
    if (!confirm("Foto löschen?")) return;
    setBusy(true);
    try {
      await removePhotos([media.path]);
      await must(sb.from("media").delete().eq("id", media.id));
      refreshAll();
      onClose();
    } catch (e) {
      setBusy(false);
      alert("Das Foto konnte nicht gelöscht werden. " + (e instanceof Error ? e.message : ""));
    }
  }
  return createPortal(
    <div className="lightbox" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      {url && <img src={url} alt="" crossOrigin="anonymous" />}
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span>{fmtDate(media.taken_at ?? media.created_at)}</span>
        <button className="link danger" disabled={busy} onClick={del}>Löschen</button>
        <button className="link" onClick={onClose}>Schließen</button>
      </div>
    </div>,
    document.body,
  );
}

export function MediaStrip({ refType, refId }: { refType: string; refId: string }) {
  const { data } = useData(() => must<Media[]>(sb.from("media").select("*").eq("ref_type", refType).eq("ref_id", refId).order("taken_at")), [refType, refId]);
  const [open, setOpen] = useState<Media | null>(null);
  if (!data?.length) return null;
  return (
    <>
      <div className="thumbs">
        {data.map((m) => <div key={m.id} className="thumb" onClick={(e) => e.stopPropagation()}><Img path={m.path} onClick={() => setOpen(m)} /></div>)}
      </div>
      {open && <Lightbox media={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export function Progress({ value }: { value: number }) {
  return <div className="progress" aria-label={`${value} %`}><div style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}

export function Busy({ on, children = "Speichert …" }: { on: boolean; children?: ReactNode }) {
  if (!on) return null;
  return <div className="busy"><div className="spinner" />{children}</div>;
}

/** Hufeisen als Symbol (dafür gibt es kein Emoji). Übernimmt Textfarbe und -größe. */
export function HorseshoeIcon() {
  return (
    <svg className="icon-inline" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 21 L5 12 A7 7 0 0 1 19 12 L19 21" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" />
      <g fill="var(--bg, #fff)">
        <circle cx="5" cy="17" r="0.9" /><circle cx="5.6" cy="12.3" r="0.9" /><circle cx="8.2" cy="8.3" r="0.9" />
        <circle cx="19" cy="17" r="0.9" /><circle cx="18.4" cy="12.3" r="0.9" /><circle cx="15.8" cy="8.3" r="0.9" />
      </g>
    </svg>
  );
}
