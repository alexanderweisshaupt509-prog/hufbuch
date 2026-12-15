import { useEffect, useMemo, useState } from "react";
import { addDays, Exercise, fmtDate, Goal, Horse, must, refreshAll, sb, Session, SkillStatus, today, useData } from "../lib/supabase";
import { GOOD_DAYS, goalProgress, goodDaysByExercise } from "../lib/progress";
import { Empty, ErrorBox, Field, MediaStrip, Progress, Segmented, Sheet } from "../components/ui";
import SessionForm from "./SessionForm";

type Seg = "ziele" | "koennen" | "verlauf";
const STATUS_LABEL = { offen: "nicht begonnen", in_arbeit: "in Arbeit", sicher: "sicher" } as const;
const NEXT: Record<string, SkillStatus["status"]> = { offen: "in_arbeit", in_arbeit: "sicher", sicher: "offen" };

const TEMPLATES = [
  { key: "einstieg", title: "Einstieg", weeks: 4, days: 3, minutes: 20, category: "Alltag", ex: ["Führen in Position", "Anhalten und Stehen", "Rückwärtsrichten", "Target berühren", "Kopf senken"] },
  { key: "aufbau", title: "Aufbau", weeks: 8, days: 4, minutes: 20, category: "Gelassenheit", ex: ["Vorhand weichen", "Hinterhand weichen", "Stangen und Stangengasse", "Pylonen-Slalom", "Plane betreten", "Flagge und Regenschirm", "Podest"] },
  { key: "kunststueck", title: "Kunststück", weeks: 12, days: 4, minutes: 20, category: "Kunststück", ex: ["Ball schieben", "Lächeln"] },
  { key: "abzeichen", title: "Bodenarbeitsabzeichen Stufe 1", weeks: 12, days: 4, minutes: 25, category: "Abzeichen", ex: ["Führen in Position", "Anhalten und Stehen", "Rückwärtsrichten", "Tempo- und Gangartwechsel", "Warten ohne Anbinden"] },
];

export default function Training({ horse }: { horse: Horse }) {
  const [seg, setSeg] = useState<Seg>("ziele");
  const [session, setSession] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  return (
    <>
      <div className="page-head">
        <h1>Training</h1>
        <button className="btn small" onClick={() => setSession(true)}>＋ Training</button>
      </div>
      {toast && <div className="note" onClick={() => setToast(null)}>{toast}</div>}
      <Segmented value={seg} onChange={setSeg} options={[{ value: "ziele", label: "Ziele" }, { value: "koennen", label: "Können" }, { value: "verlauf", label: "Verlauf" }]} />
      {seg === "ziele" && <Goals horse={horse} />}
      {seg === "koennen" && <Skills horse={horse} />}
      {seg === "verlauf" && <History horse={horse} />}
      {session && <SessionForm horse={horse} onClose={() => setSession(false)} onDone={setToast} />}
    </>
  );
}

function useSkills(horseId: string) {
  return useData(async () => {
    const [ex, st, gd] = await Promise.all([
      must<Exercise[]>(sb.from("exercises").select("*").order("level").order("sort").order("name")),
      must<SkillStatus[]>(sb.from("skill_status").select("*").eq("horse_id", horseId)),
      goodDaysByExercise(horseId),
    ]);
    return { ex, status: new Map(st.map((s) => [s.exercise_id, s.status])), goodDays: gd.goodDays };
  }, [horseId]);
}

function Goals({ horse }: { horse: Horse }) {
  const goals = useData(() => must<Goal[]>(sb.from("goals").select("*, goal_exercises(exercise_id)").eq("horse_id", horse.id).order("status").order("target_date")), [horse.id]);
  const skills = useSkills(horse.id);
  const [edit, setEdit] = useState<Goal | "new" | null>(null);
  const exName = (id: string) => skills.data?.ex.find((e) => e.id === id)?.name ?? "";

  return (
    <>
      <ErrorBox error={goals.error} />
      {goals.data?.length === 0 && <Empty>Noch keine Ziele. Leg ein Ziel aus einer Vorlage an, z. B. „Einstieg“ für 4 Wochen.</Empty>}
      {goals.data?.map((g) => {
        const ids = g.goal_exercises?.map((x) => x.exercise_id) ?? [];
        const p = skills.data ? goalProgress(ids, skills.data.status) : 0;
        const total = g.target_date ? (new Date(g.target_date).getTime() - new Date(g.start_date).getTime()) : 0;
        const passed = total ? Math.min(100, Math.round(((Date.now() - new Date(g.start_date).getTime()) / total) * 100)) : null;
        return (
          <div key={g.id} className={`card goal ${g.status !== "aktiv" ? "dim" : ""}`} onClick={() => setEdit(g)}>
            <div className="goal-head">
              <strong>{g.title}</strong>
              <span className="badge">{g.status === "aktiv" ? `${p} %` : g.status}</span>
            </div>
            <Progress value={p} />
            <div className="muted small">
              {fmtDate(g.start_date)} bis {fmtDate(g.target_date)}
              {passed != null && g.status === "aktiv" && ` · ${passed} % der Zeit vergangen`}
              {g.days_per_week && ` · ${g.days_per_week}×/Woche à ${g.minutes_per_session} Min.`}
            </div>
            <div className="chips small">
              {ids.map((id) => (
                <span key={id} className={`chip ${skills.data?.status.get(id) ?? "offen"}`}>{exName(id)}</span>
              ))}
            </div>
          </div>
        );
      })}
      <button className="btn secondary" onClick={() => setEdit("new")}>＋ Ziel anlegen</button>
      {edit && <GoalForm horse={horse} goal={edit === "new" ? undefined : edit} exercises={skills.data?.ex ?? []} onClose={() => setEdit(null)} />}
    </>
  );
}

function GoalForm({ horse, goal, onClose }: { horse: Horse; goal?: Goal; exercises?: Exercise[]; onClose: () => void }) {
  const lib = useData(() => must<Exercise[]>(sb.from("exercises").select("*").order("level").order("sort").order("name")), []);
  const exercises = lib.data ?? [];
  const [pendingTpl, setPendingTpl] = useState<string | null>(null);
  const [title, setTitle] = useState(goal?.title ?? "");
  const [category, setCategory] = useState(goal?.category ?? "Alltag");
  const [start, setStart] = useState(goal?.start_date ?? today());
  const [target, setTarget] = useState(goal?.target_date ?? addDays(today(), 28));
  const [days, setDays] = useState(String(goal?.days_per_week ?? 4));
  const [mins, setMins] = useState(String(goal?.minutes_per_session ?? 20));
  const [status, setStatus] = useState(goal?.status ?? "aktiv");
  const [notes, setNotes] = useState(goal?.notes ?? "");
  const [sel, setSel] = useState<Set<string>>(new Set(goal?.goal_exercises?.map((x) => x.exercise_id) ?? []));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function applyTemplate(key: string) {
    const t = TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    setTitle(t.title); setCategory(t.category); setDays(String(t.days)); setMins(String(t.minutes));
    setTarget(addDays(start, t.weeks * 7));
    setPendingTpl(key);
  }
  useEffect(() => {
    const t = TEMPLATES.find((x) => x.key === pendingTpl);
    if (!t || !lib.data) return;
    setSel(new Set(lib.data.filter((e) => t.ex.includes(e.name)).map((e) => e.id)));
    setPendingTpl(null);
  }, [pendingTpl, lib.data]);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function save() {
    if (!title.trim()) { setErr("Bitte einen Titel eingeben."); return; }
    setBusy(true); setErr(null);
    try {
      const row = { horse_id: horse.id, title: title.trim(), category, start_date: start, target_date: target || null, days_per_week: Number(days) || null, minutes_per_session: Number(mins) || null, status, notes: notes || null };
      const g = goal
        ? await must<Goal>(sb.from("goals").update(row).eq("id", goal.id).select().single())
        : await must<Goal>(sb.from("goals").insert(row).select().single());
      await must(sb.from("goal_exercises").delete().eq("goal_id", g.id));
      if (sel.size) await must(sb.from("goal_exercises").insert([...sel].map((exercise_id) => ({ goal_id: g.id, exercise_id }))));
      refreshAll(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  async function del() {
    if (!goal || !confirm("Ziel löschen?")) return;
    await must(sb.from("goals").delete().eq("id", goal.id));
    refreshAll(); onClose();
  }

  return (
    <Sheet title={goal ? "Ziel bearbeiten" : "Neues Ziel"} onClose={onClose} footer={<button className="btn" disabled={busy} onClick={save}>Speichern</button>}>
      {!goal && (
        <Field label="Vorlage">
          <select defaultValue="" onChange={(e) => applyTemplate(e.target.value)}>
            <option value="">Eigenes Ziel</option>
            {TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.title} ({t.weeks} Wochen)</option>)}
          </select>
        </Field>
      )}
      <Field label="Titel"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Hufe geben beim Schmied" /></Field>
      <Field label="Kategorie">
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {["Alltag", "Gelassenheit", "Fitness/Gewicht", "Abzeichen", "Kunststück", "Sonstiges"].map((c) => <option key={c}>{c}</option>)}
        </select>
      </Field>
      <div className="row2">
        <Field label="Start"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Zieldatum"><input type="date" value={target ?? ""} onChange={(e) => setTarget(e.target.value)} /></Field>
      </div>
      <div className="quick">
        {[4, 8, 12].map((w) => <button key={w} className="chip" onClick={() => setTarget(addDays(start, w * 7))}>{w} Wochen</button>)}
      </div>
      <div className="row2">
        <Field label="Tage pro Woche"><input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        <Field label="Minuten pro Einheit"><input inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value)} /></Field>
      </div>
      {goal && (
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="aktiv">aktiv</option><option value="erreicht">erreicht</option><option value="pausiert">pausiert</option><option value="abgebrochen">abgebrochen</option>
          </select>
        </Field>
      )}
      <h3>Übungen</h3>
      {[1, 2, 3].map((lvl) => (
        <div key={lvl}>
          <div className="muted small">Stufe {lvl}</div>
          <div className="chips">
            {exercises.filter((e) => e.level === lvl).map((e) => (
              <button key={e.id} className={`chip ${sel.has(e.id) ? "on" : ""}`} onClick={() => toggle(e.id)}>{e.name}</button>
            ))}
          </div>
        </div>
      ))}
      <Field label="Notizen"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <ErrorBox error={err} />
      {goal && <button className="link danger" onClick={del}>Ziel löschen</button>}
    </Sheet>
  );
}

function Skills({ horse }: { horse: Horse }) {
  const skills = useSkills(horse.id);
  const [open, setOpen] = useState<Exercise | null>(null);
  const [add, setAdd] = useState(false);

  async function cycle(ex: Exercise) {
    const cur = skills.data?.status.get(ex.id) ?? "offen";
    await must(sb.from("skill_status").upsert({ horse_id: horse.id, exercise_id: ex.id, status: NEXT[cur], since: today() }));
    refreshAll();
  }

  const counts = useMemo(() => {
    const c = { sicher: 0, in_arbeit: 0 };
    skills.data?.status.forEach((v) => { if (v === "sicher") c.sicher++; else if (v === "in_arbeit") c.in_arbeit++; });
    return c;
  }, [skills.data]);

  return (
    <>
      <ErrorBox error={skills.error} />
      <p className="muted small">
        {counts.sicher} sicher · {counts.in_arbeit} in Arbeit. Tippe auf den Status, um ihn zu ändern. Automatisch „sicher“ nach 8 von 10 Treffern an {GOOD_DAYS} Tagen.
      </p>
      {[1, 2, 3].map((lvl) => (
        <div key={lvl} className="card">
          <h3>Stufe {lvl}: {lvl === 1 ? "Grundlagen" : lvl === 2 ? "Geschicklichkeit & Gelassenheit" : "Kunststücke"}</h3>
          {skills.data?.ex.filter((e) => e.level === lvl).map((e) => {
            const st = skills.data!.status.get(e.id) ?? "offen";
            const days = skills.data!.goodDays.get(e.id)?.size ?? 0;
            return (
              <div key={e.id} className="skill-row">
                <button className="skill-name" onClick={() => setOpen(e)}>
                  {e.name}
                  {st !== "sicher" && days > 0 && <span className="muted small"> · {days}/{GOOD_DAYS} gute Tage</span>}
                </button>
                <button className={`status ${st}`} onClick={() => cycle(e)}>{STATUS_LABEL[st]}</button>
              </div>
            );
          })}
        </div>
      ))}
      <button className="btn secondary" onClick={() => setAdd(true)}>＋ Eigene Übung</button>
      {open && (
        <Sheet title={open.name} onClose={() => setOpen(null)}>
          <p><span className="badge">{open.category}</span> <span className="badge">Stufe {open.level}</span></p>
          {open.prerequisite && <p><strong>Voraussetzung:</strong> {open.prerequisite}</p>}
          {open.criterion && <p><strong>Klappt, wenn:</strong> {open.criterion}</p>}
          {open.pony_hint && <p><strong>Pony-Hinweis:</strong> {open.pony_hint}</p>}
          {open.description && <p>{open.description}</p>}
          <p className="muted small">Erfolgskriterium: 8 von 10 Wiederholungen auf Signal, an 3 verschiedenen Tagen.</p>
          {open.user_id && <button className="link danger" onClick={async () => { if (confirm("Übung löschen?")) { await must(sb.from("exercises").delete().eq("id", open.id)); refreshAll(); setOpen(null); } }}>Übung löschen</button>}
        </Sheet>
      )}
      {add && <ExerciseForm onClose={() => setAdd(false)} />}
    </>
  );
}

function ExerciseForm({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ name: "", category: "Grundlagen", level: "1", prerequisite: "", criterion: "", pony_hint: "", description: "" });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save() {
    if (!f.name.trim()) { setErr("Bitte einen Namen eingeben."); return; }
    try {
      await must(sb.from("exercises").insert({ ...f, name: f.name.trim(), level: Number(f.level), sort: 200 }));
      refreshAll(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  return (
    <Sheet title="Eigene Übung" onClose={onClose} footer={<button className="btn" onClick={save}>Speichern</button>}>
      <Field label="Name"><input value={f.name} onChange={set("name")} /></Field>
      <div className="row2">
        <Field label="Kategorie">
          <select value={f.category} onChange={set("category")}>{["Grundlagen", "Geschicklichkeit", "Gelassenheit", "Trick"].map((c) => <option key={c}>{c}</option>)}</select>
        </Field>
        <Field label="Stufe">
          <select value={f.level} onChange={set("level")}><option>1</option><option>2</option><option>3</option></select>
        </Field>
      </div>
      <Field label="Voraussetzung"><input value={f.prerequisite} onChange={set("prerequisite")} /></Field>
      <Field label="Klappt, wenn …"><input value={f.criterion} onChange={set("criterion")} /></Field>
      <Field label="Pony-Hinweis"><input value={f.pony_hint} onChange={set("pony_hint")} /></Field>
      <Field label="Beschreibung / Schritte"><textarea rows={3} value={f.description} onChange={set("description")} /></Field>
      <ErrorBox error={err} />
    </Sheet>
  );
}

function History({ horse }: { horse: Horse }) {
  const data = useData(async () => {
    const [sessions, ex] = await Promise.all([
      must<Session[]>(sb.from("sessions").select("*, session_exercises(*)").eq("horse_id", horse.id).eq("kind", "training").order("started_at", { ascending: false }).limit(200)),
      must<Exercise[]>(sb.from("exercises").select("id, name")),
    ]);
    return { sessions, names: new Map(ex.map((e) => [e.id, e.name])) };
  }, [horse.id]);

  const weeks = useMemo(() => {
    const out: { label: string; min: number; n: number }[] = [];
    const now = new Date();
    const monday = new Date(now); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    for (let i = 7; i >= 0; i--) {
      const from = new Date(monday); from.setDate(from.getDate() - i * 7);
      const to = new Date(from); to.setDate(to.getDate() + 7);
      const s = (data.data?.sessions ?? []).filter((x) => { const d = new Date(x.started_at); return d >= from && d < to; });
      out.push({ label: from.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }), min: s.reduce((a, b) => a + (b.duration_min ?? 0), 0), n: s.length });
    }
    return out;
  }, [data.data]);
  const max = Math.max(30, ...weeks.map((w) => w.min));

  return (
    <>
      <ErrorBox error={data.error} />
      <div className="card">
        <h3>Minuten pro Woche</h3>
        <div className="bars">
          {weeks.map((w) => (
            <div key={w.label} className="bar-col" title={`${w.min} Min., ${w.n} Einheiten`}>
              <span className="bar-val">{w.min || ""}</span>
              <div className="bar" style={{ height: `${(w.min / max) * 100}%` }} />
              <span className="bar-label">{w.label}</span>
            </div>
          ))}
        </div>
      </div>
      {data.data?.sessions.length === 0 && <Empty>Noch keine Trainings erfasst.</Empty>}
      {data.data?.sessions.map((s) => (
        <div key={s.id} className="card">
          <div className="goal-head">
            <strong>{new Date(s.started_at).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}</strong>
            <span className="muted">{s.duration_min ?? 0} Min.{s.mood ? " · " + ["😣", "😕", "😐", "🙂", "🤩"][s.mood - 1] : ""}</span>
          </div>
          <div className="chips small">
            {s.session_exercises?.map((x) => (
              <span key={x.id} className="chip">{data.data!.names.get(x.exercise_id)}{x.successes != null ? ` ${x.successes}/${x.attempts}` : ""}</span>
            ))}
          </div>
          {s.note && <p>{s.note}</p>}
          <MediaStrip refType="session" refId={s.id} />
          <button className="link danger small" onClick={async () => { if (confirm("Training löschen?")) { await must(sb.from("sessions").delete().eq("id", s.id)); refreshAll(); } }}>Löschen</button>
        </div>
      ))}
    </>
  );
}
