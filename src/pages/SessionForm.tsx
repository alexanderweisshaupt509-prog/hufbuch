import { useEffect, useMemo, useState } from "react";
import { Exercise, Goal, Horse, isNetworkError, must, refreshAll, sb, SessionEx, useData } from "../lib/supabase";
import { queuePhotos, saveEntry } from "../lib/offline";
import { ErrorBox, Field, FilePick, PendingPhotos, Sheet, Stars } from "../components/ui";

const TIMER_KEY = "hufbuch-timer";
const MOODS = ["😣", "😕", "😐", "🙂", "🤩"];

function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export default function SessionForm({ horse, onClose, onDone }: { horse: Horse; onClose: () => void; onDone?: (msg: string) => void }) {
  const lib = useData(async () => {
    const [ex, goals] = await Promise.all([
      must<Exercise[]>(sb.from("exercises").select("*").order("level").order("sort")),
      must<Goal[]>(sb.from("goals").select("*, goal_exercises(exercise_id)").eq("horse_id", horse.id).eq("status", "aktiv")),
    ]);
    return { ex, goals };
  }, [horse.id]);

  const saved = JSON.parse(localStorage.getItem(TIMER_KEY) ?? "null") as { horse: string; start: number } | null;
  const [timerStart, setTimerStart] = useState<number | null>(saved?.horse === horse.id ? saved.start : null);
  const [elapsed, setElapsed] = useState(0);
  const [when, setWhen] = useState(nowLocal());
  const [minutes, setMinutes] = useState("");
  const [selected, setSelected] = useState<Record<string, SessionEx>>({});
  const [mood, setMood] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [custom, setCustom] = useState("");
  const [added, setAdded] = useState<Exercise[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!timerStart) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - timerStart) / 1000)), 1000);
    setElapsed(Math.floor((Date.now() - timerStart) / 1000));
    return () => clearInterval(t);
  }, [timerStart]);

  const goalExIds = useMemo(() => new Set((lib.data?.goals ?? []).flatMap((g) => g.goal_exercises?.map((x) => x.exercise_id) ?? [])), [lib.data]);
  const exercises = useMemo(() => [...(lib.data?.ex ?? []), ...added.filter((a) => !lib.data?.ex.some((e) => e.id === a.id))], [lib.data, added]);
  const visible = showAll || goalExIds.size === 0 ? exercises : exercises.filter((e) => goalExIds.has(e.id) || selected[e.id]);

  function startTimer() {
    const s = Date.now();
    localStorage.setItem(TIMER_KEY, JSON.stringify({ horse: horse.id, start: s }));
    setTimerStart(s);
    setWhen(nowLocal());
  }
  function stopTimer() {
    if (!timerStart) return;
    setMinutes(String(Math.max(1, Math.round((Date.now() - timerStart) / 60000))));
    localStorage.removeItem(TIMER_KEY);
    setTimerStart(null);
  }
  function toggle(ex: Exercise) {
    setSelected((s) => {
      const n = { ...s };
      if (n[ex.id]) delete n[ex.id];
      else n[ex.id] = { exercise_id: ex.id, attempts: 10, successes: null, rating: null };
      return n;
    });
  }
  async function addCustom() {
    const name = custom.trim();
    if (!name) return;
    setErr(null);
    const existing = exercises.find((e) => e.name.toLowerCase() === name.toLowerCase());
    try {
      // Unbekannte Übung wird als eigene Übung gespeichert, damit sie künftig zur Auswahl steht und Fortschritt bekommt.
      const ex = existing ?? await must<Exercise>(sb.from("exercises").insert({ name, category: "Eigene", level: 1, sort: 200 }).select("*").single());
      if (!existing) setAdded((a) => [...a, ex]);
      setSelected((s) => (s[ex.id] ? s : { ...s, [ex.id]: { exercise_id: ex.id, attempts: 10, successes: null, rating: null } }));
      setCustom("");
    } catch (e) {
      setErr(isNetworkError(e) ? "Ohne Netz lassen sich keine neuen Übungen anlegen. Schreib sie solange in die Notiz." : e instanceof Error ? e.message : String(e));
    }
  }
  const upd = (id: string, patch: Partial<SessionEx>) => setSelected((s) => ({ ...s, [id]: { ...s[id], ...patch } }));

  async function save() {
    setBusy(true); setErr(null);
    try {
      let dur = Number(minutes) || 0;
      if (timerStart) { dur = Math.max(1, Math.round((Date.now() - timerStart) / 60000)); }
      const id = crypto.randomUUID(), started_at = new Date(when).toISOString();
      const rows = Object.values(selected).map((x) => ({
        id: crypto.randomUUID(), session_id: id, exercise_id: x.exercise_id,
        attempts: x.successes == null ? null : x.attempts, successes: x.successes, rating: x.rating,
      }));
      const res = await saveEntry({
        label: `Training · ${dur} Min.`, horseId: horse.id, skillsFor: horse.id,
        ops: [
          { table: "sessions", op: "insert", row: { id, horse_id: horse.id, kind: "training", started_at, duration_min: dur, mood, note: note || null } },
          ...rows.map((row) => ({ table: "session_exercises", op: "insert" as const, row })),
        ],
        photos: await queuePhotos(photos, "fotos", { horseId: horse.id, refType: "session", refId: id }),
        preview: { date: started_at, text: note || (rows.length ? `${rows.length} Übungen` : null) },
      });
      localStorage.removeItem(TIMER_KEY);
      refreshAll();
      const names = exercises.filter((e) => res.newlySafe.includes(e.id)).map((e) => e.name);
      onDone?.(res.status === "wartet" ? "Training auf dem iPhone gespeichert. Es wird übertragen, sobald wieder Netz da ist."
        : names.length ? `Training gespeichert. Neu sicher: ${names.join(", ")} 🎉` : "Training gespeichert.");
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0"), ss = String(elapsed % 60).padStart(2, "0");

  return (
    <Sheet title="Training" onClose={onClose} footer={<button className="btn" disabled={busy} onClick={save}>{busy ? "Speichert …" : "Training speichern"}</button>}>
      <div className="card timer">
        {timerStart ? (
          <>
            <div className="timer-big">{mm}:{ss}</div>
            <button className="btn secondary" onClick={stopTimer}>Stopp</button>
          </>
        ) : (
          <>
            <button className="btn" onClick={startTimer}>▶︎ Timer starten</button>
            <span className="muted">oder Dauer eintragen</span>
          </>
        )}
      </div>
      <div className="row2">
        <Field label="Beginn"><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
        <Field label="Dauer (Min.)"><input inputMode="numeric" value={timerStart ? "läuft" : minutes} disabled={!!timerStart} onChange={(e) => setMinutes(e.target.value)} /></Field>
      </div>

      <h3>Geübt</h3>
      <div className="chips">
        {visible.map((e) => (
          <button key={e.id} className={`chip ${selected[e.id] ? "on" : ""}`} onClick={() => toggle(e)}>{e.name}</button>
        ))}
      </div>
      {goalExIds.size > 0 && (
        <button className="link" onClick={() => setShowAll(!showAll)}>{showAll ? "Nur Übungen aus Zielen" : "Alle Übungen zeigen"}</button>
      )}
      <div className="custom-ex">
        <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Andere Übung eintragen …"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} enterKeyHint="done" />
        <button className="btn secondary" disabled={!custom.trim()} onClick={addCustom}>＋</button>
      </div>

      {Object.values(selected).map((x) => {
        const ex = exercises.find((e) => e.id === x.exercise_id)!;
        return (
          <div key={x.exercise_id} className="card ex-result">
            <strong>{ex.name}</strong>
            {ex.criterion && <div className="hint">Klappt, wenn: {ex.criterion}</div>}
            <div className="ex-row">
              <span>Treffer</span>
              <div className="stepper">
                <button onClick={() => upd(x.exercise_id, { successes: Math.max(0, (x.successes ?? 0) - 1) })}>−</button>
                <span>{x.successes ?? "–"} / </span>
                <input inputMode="numeric" value={x.attempts ?? ""} onChange={(e) => upd(x.exercise_id, { attempts: Number(e.target.value) || null })} />
                <button onClick={() => upd(x.exercise_id, { successes: Math.min(x.attempts ?? 10, (x.successes ?? 0) + 1) })}>+</button>
              </div>
            </div>
            <div className="ex-row"><span>Gefühl</span><Stars value={x.rating} onChange={(v) => upd(x.exercise_id, { rating: v })} /></div>
          </div>
        );
      })}

      <h3>Stimmung</h3>
      <div className="moods">
        {MOODS.map((m, i) => (
          <button key={i} className={mood === i + 1 ? "on" : ""} onClick={() => setMood(i + 1)} aria-label={`Stimmung ${i + 1}`}>{m}</button>
        ))}
      </div>
      <Field label="Notiz"><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Was lief gut, was war schwierig?" /></Field>
      <PendingPhotos files={photos} onRemove={(i) => setPhotos(photos.filter((_, j) => j !== i))} />
      <FilePick label="📷 Fotos hinzufügen" onFiles={(f) => setPhotos([...photos, ...f])} />
      <ErrorBox error={err ?? lib.error} />
    </Sheet>
  );
}
