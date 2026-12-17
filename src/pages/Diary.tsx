import { useEffect, useMemo, useState } from "react";
import { addPhotos, fmtEur, HealthRecord, HoofCare, Horse, Media, must, refreshAll, sb, Session, useData } from "../lib/supabase";
import ShareSheet from "../components/ShareSheet";
import { Job, queuePhotos, saveEntry, usePending } from "../lib/offline";
import { Busy, Empty, ErrorBox, Field, FilePick, Img, Lightbox, MediaStrip, PendingPhotos, Segmented, Sheet } from "../components/ui";

type Filter = "alle" | "training" | "notiz" | "gesundheit" | "fotos";
type Item =
  | { kind: "session"; date: string; s: Session }
  | { kind: "health"; date: string; h: HealthRecord }
  | { kind: "hoof"; date: string; h: HoofCare }
  | { kind: "photos"; date: string; m: Media[] };

export default function Diary({ horse }: { horse: Horse }) {
  const [filter, setFilter] = useState<Filter>("alle");
  const [note, setNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pending = usePending().filter((j) => j.horseId === horse.id && j.preview);

  const data = useData(async () => {
    const [sessions, health, hoof, media] = await Promise.all([
      must<Session[]>(sb.from("sessions").select("*, session_exercises(id)").eq("horse_id", horse.id).order("started_at", { ascending: false }).limit(300)),
      must<HealthRecord[]>(sb.from("health_records").select("*").eq("horse_id", horse.id).order("date", { ascending: false })),
      must<HoofCare[]>(sb.from("hoof_care").select("*").eq("horse_id", horse.id).order("date", { ascending: false })),
      must<Media[]>(sb.from("media").select("*").eq("horse_id", horse.id).order("taken_at", { ascending: false }).limit(1000)),
    ]);
    return { sessions, health, hoof, media };
  }, [horse.id]);

  const items = useMemo(() => {
    if (!data.data) return [];
    const out: Item[] = [];
    for (const s of data.data.sessions) out.push({ kind: "session", date: s.started_at, s });
    for (const h of data.data.health) out.push({ kind: "health", date: h.date + "T12:00:00", h });
    for (const h of data.data.hoof) out.push({ kind: "hoof", date: h.date + "T12:00:00", h });
    const loose = new Map<string, Media[]>();
    for (const m of data.data.media.filter((m) => !m.ref_type)) {
      const d = (m.taken_at ?? m.created_at).slice(0, 10);
      if (!loose.has(d)) loose.set(d, []);
      loose.get(d)!.push(m);
    }
    for (const [d, m] of loose) out.push({ kind: "photos", date: d + "T12:00:00", m });
    out.sort((a, b) => b.date.localeCompare(a.date));
    return out.filter((i) =>
      filter === "alle" ||
      (filter === "training" && i.kind === "session" && i.s.kind === "training") ||
      (filter === "notiz" && i.kind === "session" && i.s.kind === "notiz") ||
      (filter === "gesundheit" && (i.kind === "health" || i.kind === "hoof")) ||
      (filter === "fotos" && i.kind === "photos"));
  }, [data.data, filter]);

  async function importPhotos(files: File[]) {
    setBusy(true); setErr(null);
    try { await addPhotos(files, horse.id); refreshAll(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <div className="page-head">
        <h1>Tagebuch</h1>
        <button className="btn small" onClick={() => setNote(true)}>＋ Eintrag</button>
      </div>
      <div className="card import">
        <FilePick label="🖼 Ältere Fotos aus der Mediathek" onFiles={importPhotos} className="btn secondary" />
        <span className="hint">Fotos werden nach Aufnahmedatum einsortiert.</span>
      </div>
      <Busy on={busy}>Fotos werden hochgeladen …</Busy>
      <ErrorBox error={err ?? data.error} />
      <Segmented value={filter} onChange={setFilter} options={[
        { value: "alle", label: "Alle" }, { value: "training", label: "Training" }, { value: "notiz", label: "Notizen" },
        { value: "gesundheit", label: "Gesundheit" }, { value: "fotos", label: "Fotos" },
      ]} />
      {filter === "fotos" ? <Gallery media={data.data?.media ?? []} /> : (
        <div className="feed">
          {filter === "alle" && pending.map((j) => <PendingItem key={j.id} job={j} />)}
          {items.length === 0 && !data.loading && <Empty>Noch keine Einträge. Starte mit einem Training, einer Notiz oder alten Fotos.</Empty>}
          {items.map((i) => <FeedItem key={i.kind + (i.kind === "photos" ? i.date : i.kind === "session" ? i.s.id : i.h.id)} item={i} horse={horse} />)}
        </div>
      )}
      {note && <NoteForm horse={horse} onClose={() => setNote(false)} />}
    </>
  );
}

function FeedItem({ item, horse }: { item: Item; horse: Horse }) {
  const [share, setShare] = useState(false);
  const day = new Date(item.date).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "long", year: "numeric" });
  if (item.kind === "session") {
    const s = item.s;
    return (
      <div className="card feed-item">
        <div className="feed-meta"><span className={`dot ${s.kind}`} />{day}</div>
        <strong>{s.kind === "training" ? `Training · ${s.duration_min ?? 0} Min.` : "Notiz"}{s.mood ? " " + ["😣", "😕", "😐", "🙂", "🤩"][s.mood - 1] : ""}</strong>
        {s.kind === "training" && !!s.session_exercises?.length && <div className="muted small">{s.session_exercises.length} Übungen</div>}
        {s.note && <p className="pre">{s.note}</p>}
        <MediaStrip refType="session" refId={s.id} />
        <div className="feed-actions">
          <button className="link small" onClick={() => setShare(true)}>📤 Teilen</button>
          {s.kind === "notiz" && <button className="link danger small" onClick={async () => { if (confirm("Eintrag löschen?")) { await must(sb.from("sessions").delete().eq("id", s.id)); refreshAll(); } }}>Löschen</button>}
        </div>
        {share && <SessionShare horse={horse} s={s} day={day} onClose={() => setShare(false)} />}
      </div>
    );
  }
  if (item.kind === "health") {
    const h = item.h;
    return (
      <div className="card feed-item">
        <div className="feed-meta"><span className="dot health" />{day}</div>
        <strong>{(() => { const t = h.type === "tierarzt" ? "Tierarzt" : h.type === "zahn" ? "Zahnkontrolle" : h.type[0].toUpperCase() + h.type.slice(1); return h.reason && h.reason !== t ? `${t} · ${h.reason}` : t; })()}</strong>
        {h.diagnosis && <p>{h.diagnosis}</p>}
        {h.cost_eur != null && <div className="muted small">{fmtEur(h.cost_eur)}</div>}
      </div>
    );
  }
  if (item.kind === "hoof") {
    const h = item.h;
    return (
      <div className="card feed-item">
        <div className="feed-meta"><span className="dot hoof" />{day}</div>
        <strong>Hufpflege · {h.done_by === "selbst" ? "selbst" : h.farrier_name || h.done_by}</strong>
        {!!h.measures?.length && <div className="muted small">{h.measures.join(", ")}</div>}
        <MediaStrip refType="hoof" refId={h.id} />
      </div>
    );
  }
  return (
    <div className="card feed-item">
      <div className="feed-meta"><span className="dot photo" />{day}</div>
      <PhotoGrid media={item.m} />
    </div>
  );
}

function SessionShare({ horse, s, day, onClose }: { horse: Horse; s: Session; day: string; onClose: () => void }) {
  const media = useData(() => must<Media[]>(sb.from("media").select("*").eq("ref_type", "session").eq("ref_id", s.id).order("taken_at")), [s.id]);
  const what = s.kind === "training" ? `Training (${s.duration_min ?? 0} Min.)` : "Tagebuch";
  const text = [`Hallo, hier ein Update zu ${horse.name} vom ${day}:`, ``, s.note ?? what].join("\n");
  return <ShareSheet horse={horse} title={`${what} · ${day}`} text={text} paths={(media.data ?? []).map((m) => m.path)} onClose={onClose} />;
}

/** Eintrag, der noch auf dem iPhone wartet und noch nicht übertragen ist. */
function PendingItem({ job }: { job: Job }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const u = job.photos.filter((p) => p.media).map((p) => URL.createObjectURL(p.blob));
    setUrls(u);
    return () => u.forEach(URL.revokeObjectURL);
  }, [job]);
  const day = new Date(job.preview!.date).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "long", year: "numeric" });
  return (
    <div className="card feed-item pending">
      <div className="feed-meta"><span className="dot pending" />{day}</div>
      <div className="pending-tag small">⟳ Wird übertragen, sobald Netz da ist</div>
      <strong>{job.label}</strong>
      {job.preview?.text && <p className="pre">{job.preview.text}</p>}
      {urls.length > 0 && <div className="thumbs">{urls.map((u) => <div key={u} className="thumb"><img src={u} alt="" /></div>)}</div>}
      {job.error && <div className="error small">{job.error}</div>}
    </div>
  );
}

function PhotoGrid({ media }: { media: Media[] }) {
  const [open, setOpen] = useState<Media | null>(null);
  return (
    <>
      <div className="grid">
        {media.map((m) => <Img key={m.id} path={m.path} className="grid-img" onClick={() => setOpen(m)} />)}
      </div>
      {open && <Lightbox media={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Gallery({ media }: { media: Media[] }) {
  const images = media.filter((m) => m.mime?.startsWith("image/"));
  if (!images.length) return <Empty>Noch keine Fotos.</Empty>;
  return <PhotoGrid media={images} />;
}

function NoteForm({ horse, onClose }: { horse: Horse; onClose: () => void }) {
  const [date, setDate] = useState(() => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); });
  const [text, setText] = useState("");
  const [mood, setMood] = useState<number | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    if (!text.trim() && !photos.length) { setErr("Bitte Text oder Fotos hinzufügen."); return; }
    setBusy(true); setErr(null);
    try {
      const id = crypto.randomUUID(), started_at = new Date(date).toISOString();
      await saveEntry({
        label: "Tagebuch-Notiz", horseId: horse.id,
        ops: [{ table: "sessions", op: "insert", row: { id, horse_id: horse.id, kind: "notiz", started_at, duration_min: 0, note: text || null, mood } }],
        photos: await queuePhotos(photos, "fotos", { horseId: horse.id, refType: "session", refId: id }),
        preview: { date: started_at, text: text || null },
      });
      refreshAll(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Tagebuch-Eintrag" onClose={onClose} footer={<button className="btn" disabled={busy} onClick={save}>{busy ? "Speichert …" : "Speichern"}</button>}>
      <Field label="Datum"><input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Was war heute?"><textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ausritt, Spaziergang, Beobachtungen …" /></Field>
      <div className="moods">
        {["😣", "😕", "😐", "🙂", "🤩"].map((m, i) => <button key={i} className={mood === i + 1 ? "on" : ""} onClick={() => setMood(i + 1)}>{m}</button>)}
      </div>
      <PendingPhotos files={photos} onRemove={(i) => setPhotos(photos.filter((_, j) => j !== i))} />
      <FilePick label="📷 Fotos hinzufügen" onFiles={(f) => setPhotos([...photos, ...f])} />
      <ErrorBox error={err} />
    </Sheet>
  );
}

