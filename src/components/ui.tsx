import { ReactNode, useEffect, useRef, useState } from "react";
import { Media, must, sb, useData, useSignedUrl, fmtDate, refreshAll } from "../lib/supabase";

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Abbrechen</button>
          <strong>{title}</strong>
          <span style={{ width: 70 }} />
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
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

export function Img({ path, alt = "", className, onClick }: { path: string | null | undefined; alt?: string; className?: string; onClick?: () => void }) {
  const url = useSignedUrl(path);
  if (!url) return <div className={`img-ph ${className ?? ""}`} onClick={onClick} />;
  return <img src={url} alt={alt} className={className} loading="lazy" crossOrigin="anonymous" onClick={onClick} />;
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
    await sb.storage.from("media").remove([media.path]);
    await must(sb.from("media").delete().eq("id", media.id));
    refreshAll();
    onClose();
  }
  return (
    <div className="lightbox" onClick={onClose}>
      {url && <img src={url} alt="" crossOrigin="anonymous" />}
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span>{fmtDate(media.taken_at ?? media.created_at)}</span>
        <button className="link danger" disabled={busy} onClick={del}>Löschen</button>
        <button className="link" onClick={onClose}>Schließen</button>
      </div>
    </div>
  );
}

export function MediaStrip({ refType, refId }: { refType: string; refId: string }) {
  const { data } = useData(() => must<Media[]>(sb.from("media").select("*").eq("ref_type", refType).eq("ref_id", refId).order("taken_at")), [refType, refId]);
  const [open, setOpen] = useState<Media | null>(null);
  if (!data?.length) return null;
  return (
    <>
      <div className="thumbs">
        {data.map((m) => <div key={m.id} className="thumb"><Img path={m.path} onClick={() => setOpen(m)} /></div>)}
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
