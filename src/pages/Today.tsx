import { useState } from "react";
import type { Tab } from "../App";
import { ageText, fmtDate, Goal, Horse, must, sb, Session, SkillStatus, useData } from "../lib/supabase";
import { goalProgress } from "../lib/progress";
import { Img, Progress } from "../components/ui";
import { useDue } from "./Health";
import SessionForm from "./SessionForm";
import DictateEntry from "./DictateEntry";

export default function Today({ horse, horses, go }: { horse: Horse; horses: Horse[]; go: (t: Tab) => void }) {
  const [session, setSession] = useState(false);
  const [dictate, setDictate] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const due = useDue(horse);
  const data = useData(async () => {
    const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const [goals, skills, week, last] = await Promise.all([
      must<Goal[]>(sb.from("goals").select("*, goal_exercises(exercise_id)").eq("horse_id", horse.id).eq("status", "aktiv").order("target_date")),
      must<SkillStatus[]>(sb.from("skill_status").select("*").eq("horse_id", horse.id)),
      must<Session[]>(sb.from("sessions").select("id, duration_min, started_at").eq("horse_id", horse.id).eq("kind", "training").gte("started_at", monday.toISOString())),
      must<Session[]>(sb.from("sessions").select("*").eq("horse_id", horse.id).order("started_at", { ascending: false }).limit(3)),
    ]);
    return { goals, skills: new Map(skills.map((s) => [s.exercise_id, s.status as string])), week, last };
  }, [horse.id]);

  const target = data.data?.goals[0]?.days_per_week ?? 4;
  const sessionsThisWeek = data.data?.week.length ?? 0;
  const minutesThisWeek = data.data?.week.reduce((s, x) => s + (x.duration_min ?? 0), 0) ?? 0;
  const urgent = (due.data?.due ?? []).filter((d) => d.days <= 14);
  const hello = new Date().getHours() < 11 ? "Guten Morgen" : new Date().getHours() < 18 ? "Hallo" : "Guten Abend";
  const facts = [horse.breed, ageText(horse.birth_date), horse.height_cm ? `${horse.height_cm} cm` : null].filter(Boolean).join(" · ");

  return (
    <>
      <div className="hero">
        <Img path={horse.photo_path} className="hero-img" />
        <div>
          <div className="muted">{hello}</div>
          <h1>{horse.name}</h1>
          {facts && <div className="muted small">{facts}</div>}
        </div>
      </div>
      {toast && <div className="note" onClick={() => setToast(null)}>{toast}</div>}

      <button className="btn big" onClick={() => setSession(true)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M7 4l13 8-13 8z" /></svg>
        Training beginnen
      </button>
      <button className="btn big secondary dictate-btn" onClick={() => setDictate(true)}>
        <span aria-hidden>🎤</span> Eintrag diktieren
        <span className="dictate-sub">Tierarzt, Hufschmied, Kauf, Training …</span>
      </button>

      <div className="card hero-card">
        <div className="week-ring">
          <Ring value={sessionsThisWeek / target} />
          <div>
            <h3>Diese Woche</h3>
            <div><span className="ring-num">{sessionsThisWeek}</span><span className="ring-of"> / {target} Einheiten</span></div>
            <div className="muted small" style={{ marginTop: 6 }}>{minutesThisWeek} Minuten trainiert</div>
          </div>
        </div>
      </div>

      {urgent.length > 0 && (
        <div className="card tap" onClick={() => go("gesundheit")}>
          <h3>Bald fällig</h3>
          {urgent.map((d) => (
            <div key={d.label + d.date} className="due-row">
              <span>{d.label}</span>
              <span className={d.days < 0 ? "overdue" : "soon"}>{d.days < 0 ? `${-d.days} Tage überfällig` : d.days === 0 ? "heute" : `in ${d.days} Tagen`}</span>
            </div>
          ))}
        </div>
      )}

      <div className="card tap" onClick={() => go("training")}>
        <h3>Ziele</h3>
        {data.data?.goals.length === 0 && <p className="muted">Noch kein aktives Ziel. Tippe hier, um eins anzulegen.</p>}
        {data.data?.goals.map((g) => {
          const p = goalProgress(g.goal_exercises?.map((x) => x.exercise_id) ?? [], data.data!.skills);
          return (
            <div key={g.id} className="goal-mini">
              <div className="goal-head"><span>{g.title}</span><span className="muted small">bis {fmtDate(g.target_date)} · {p} %</span></div>
              <Progress value={p} />
            </div>
          );
        })}
      </div>

      <div className="card tap" onClick={() => go("tagebuch")}>
        <h3>Zuletzt</h3>
        {data.data?.last.length === 0 && <p className="muted">Noch keine Einträge.</p>}
        {data.data?.last.map((s) => (
          <div key={s.id} className="due-row">
            <span>{s.kind === "training" ? `Training · ${s.duration_min ?? 0} Min.` : "Notiz"}</span>
            <span className="muted">{fmtDate(s.started_at)}</span>
          </div>
        ))}
      </div>

      {dictate && <DictateEntry horse={horse} horses={horses} onClose={() => setDictate(false)} onDone={setToast} />}
      {session && <SessionForm horse={horse} onClose={() => setSession(false)} onDone={setToast} />}
    </>
  );
}

/** Fortschrittsring für das Wochenziel (0 bis 1). */
function Ring({ value }: { value: number }) {
  const r = 40, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, value || 0));
  return (
    <svg className="ring" width="96" height="96" viewBox="0 0 96 96" role="img" aria-label={`${Math.round(v * 100)} % des Wochenziels`}>
      <circle cx="48" cy="48" r={r} fill="none" stroke="var(--hero-track)" strokeWidth="11" />
      {v > 0 && (
        <circle cx="48" cy="48" r={r} fill="none" stroke="var(--primary)" strokeWidth="11" strokeLinecap="round"
          strokeDasharray={`${c * v} ${c}`} transform="rotate(-90 48 48)" />
      )}
    </svg>
  );
}
