import { HealthRecord, Horse } from "./supabase";

/** Ab diesem Alter gilt ein Pferd nach ESCCAP als erwachsen. */
const ADULT_YEARS = 5;

export function addMonths(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number);
  const lastDay = new Date(y, m - 1 + months + 1, 0, 12).getDate();
  return new Date(y, m - 1 + months, Math.min(d, lastDay), 12).toLocaleDateString("sv-SE");
}

/**
 * Richtwert für den Abstand in Monaten nach dem strategischen Schema von ESCCAP: erwachsene Pferde
 * zweimal im Jahr (nach Weideaustrieb und bei Aufstallung), Fohlen und Jungpferde viermal im Jahr.
 * Ohne Geburtsdatum gilt der Wert für erwachsene Pferde.
 */
export function dewormingMonths(horse: Pick<Horse, "birth_date">, date: string) {
  return horse.birth_date && date < addMonths(horse.birth_date, ADULT_YEARS * 12) ? 3 : 6;
}

/** Nächste Wurmkur: eingetragener Termin, sonst Richtwert nach Alter. */
export function nextDeworming(horse: Pick<Horse, "birth_date">, r: Pick<HealthRecord, "date" | "next_date">) {
  return r.next_date ?? addMonths(r.date, dewormingMonths(horse, r.date));
}
