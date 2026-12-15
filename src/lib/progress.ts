import { must, sb, SkillStatus } from "./supabase";

/** Erfolgskriterium aus dem Konzept: 8 von 10 auf Signal (≥ 80 %, mind. 5 Versuche) an 3 verschiedenen Tagen. */
export const GOOD_RATIO = 0.8;
export const MIN_ATTEMPTS = 5;
export const GOOD_DAYS = 3;

type Row = { exercise_id: string; attempts: number | null; successes: number | null; rating: number | null; sessions: { started_at: string } | null };

export async function goodDaysByExercise(horseId: string) {
  const rows = await must<Row[]>(
    sb.from("session_exercises")
      .select("exercise_id, attempts, successes, rating, sessions!inner(started_at, horse_id)")
      .eq("sessions.horse_id", horseId),
  );
  const map = new Map<string, Set<string>>();
  const trained = new Set<string>();
  for (const r of rows) {
    trained.add(r.exercise_id);
    const day = r.sessions?.started_at.slice(0, 10);
    if (!day) continue;
    const good =
      (r.attempts != null && r.successes != null && r.attempts >= MIN_ATTEMPTS && r.successes / r.attempts >= GOOD_RATIO) ||
      (r.attempts == null && (r.rating ?? 0) >= 5);
    if (good) {
      if (!map.has(r.exercise_id)) map.set(r.exercise_id, new Set());
      map.get(r.exercise_id)!.add(day);
    }
  }
  return { goodDays: map, trained };
}

/** Nach dem Speichern eines Trainings: Status automatisch auf "in Arbeit" oder "sicher" hochstufen (nie herab). */
export async function updateSkillsAfterSession(horseId: string) {
  const [{ goodDays, trained }, current] = await Promise.all([
    goodDaysByExercise(horseId),
    must<SkillStatus[]>(sb.from("skill_status").select("*").eq("horse_id", horseId)),
  ]);
  const cur = new Map(current.map((s) => [s.exercise_id, s.status]));
  const upserts: Partial<SkillStatus>[] = [];
  for (const ex of trained) {
    const days = goodDays.get(ex)?.size ?? 0;
    const target = days >= GOOD_DAYS ? "sicher" : "in_arbeit";
    const now = cur.get(ex) ?? "offen";
    if (now === "sicher" || now === target) continue;
    upserts.push({ horse_id: horseId, exercise_id: ex, status: target, since: new Date().toLocaleDateString("sv-SE") });
  }
  if (upserts.length) await must(sb.from("skill_status").upsert(upserts));
  return upserts.filter((u) => u.status === "sicher").map((u) => u.exercise_id!);
}

export function goalProgress(exerciseIds: string[], skills: Map<string, string>) {
  if (!exerciseIds.length) return 0;
  const score = exerciseIds.reduce((s, id) => s + (skills.get(id) === "sicher" ? 1 : skills.get(id) === "in_arbeit" ? 0.4 : 0), 0);
  return Math.round((score / exerciseIds.length) * 100);
}
