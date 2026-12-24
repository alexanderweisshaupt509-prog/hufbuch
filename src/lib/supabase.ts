import { createClient, type Session as AuthSession } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";

// Öffentliche Werte: Der Publishable Key darf im Browser stehen, der Schutz kommt über Login + Row Level Security.
export const SUPABASE_URL = "https://zsmtkjwtimhcalngtycx.supabase.co";
export const SUPABASE_KEY = "sb_publishable_79h5gi94Rux26StNLg9jyA_XlXJmXzf";

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export type Horse = {
  id: string; name: string; breed: string | null; birth_date: string | null; sex: string | null;
  height_cm: number | null; weight_kg: number | null; photo_path: string | null; notes: string | null;
  hoof_interval_weeks: number;
};
export type Exercise = {
  id: string; user_id: string | null; name: string; category: string; level: number;
  prerequisite: string | null; criterion: string | null; pony_hint: string | null; description: string | null; sort: number;
};
export type SkillStatus = { horse_id: string; exercise_id: string; status: "offen" | "in_arbeit" | "sicher"; since: string | null };
export type Goal = {
  id: string; horse_id: string; title: string; category: string | null; start_date: string; target_date: string | null;
  days_per_week: number | null; minutes_per_session: number | null; status: string; notes: string | null;
  goal_exercises?: { exercise_id: string }[];
};
export type SessionEx = { id?: string; exercise_id: string; attempts: number | null; successes: number | null; rating: number | null };
export type Session = {
  id: string; horse_id: string; kind: "training" | "notiz"; started_at: string; duration_min: number | null;
  mood: number | null; note: string | null; session_exercises?: SessionEx[];
};
export type Media = { id: string; horse_id: string; path: string; mime: string | null; taken_at: string | null; ref_type: string | null; ref_id: string | null; caption: string | null; created_at: string };
export type HealthRecord = {
  id: string; horse_id: string; date: string; type: string; practice: string | null; vet: string | null; reason: string | null;
  diagnosis: string | null; treatment: string | null; medications: { name: string; dosis?: string | null; dauer?: string | null }[] | null;
  cost_eur: number | null; next_date: string | null; invoice_id: string | null; notes: string | null;
};
export type HoofCare = {
  id: string; horse_id: string; date: string; done_by: string; farrier_name: string | null; measures: string[] | null;
  finding_vl: string | null; finding_vr: string | null; finding_hl: string | null; finding_hr: string | null;
  cost_eur: number | null; next_date: string | null; invoice_id: string | null; notes: string | null;
};
export type Invoice = {
  id: string; horse_id: string; file_path: string; mime: string | null; invoice_date: string | null; practice: string | null;
  amount_eur: number | null; ai_data: InvoiceAI | null; status: string; created_at: string;
};
export type InvoiceAI = {
  art: "tierarzt" | "hufpflege" | "sonstiges"; datum: string | null; praxis: string | null; tierarzt: string | null;
  tier_name: string | null; anlass: string | null; diagnose: string | null;
  leistungen: { bezeichnung: string; betrag: number | null }[];
  medikamente: { name: string; dosis: string | null; dauer: string | null }[];
  hufpflege_massnahmen: string[]; betrag_brutto: number | null; mwst: number | null; naechster_termin: string | null;
  zusammenfassung: string;
};
export type FeedPurchase = {
  id: string; horse_id: string | null; date: string; item: "heu" | "stroh" | "pellets" | "heulage" | "kraftfutter" | "sonstiges";
  label: string | null; quantity: number | null; unit: string | null; unit_price_eur: number | null; total_eur: number;
  supplier: string | null; receipt_path: string | null; notes: string | null; created_at: string;
};
export type Weight = { id: string; horse_id: string; date: string; weight_kg: number | null; girth_cm: number | null; note: string | null };
export type AiMessage = { id: string; kind: "chat" | "analyse"; role: "user" | "assistant"; content: string; created_at: string };

// ---------- kleine Daten-Hooks ----------

let version = 0;
const listeners = new Set<() => void>();
/** Nach jedem Speichern aufrufen, damit alle Ansichten neu laden. */
export function refreshAll() {
  version++;
  listeners.forEach((l) => l());
}

export function useData<T>(load: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: string | null; loading: boolean; reload: () => void } {
  const [state, setState] = useState<{ data: T | undefined; error: string | null; loading: boolean }>({ data: undefined, error: null, loading: true });
  const [tick, setTick] = useState(version);
  useEffect(() => {
    const l = () => setTick(version);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    run().then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (e) => alive && setState((s) => ({ ...s, error: e?.message ?? String(e), loading: false })),
    );
    return () => { alive = false; };
  }, [run, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function must<T = unknown>(p: PromiseLike<{ data: any; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as T;
}

const AUTH_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;

/** Zuletzt gespeicherte Anmeldung direkt aus dem Gerätespeicher. Offline kann Supabase ein abgelaufenes
 *  Zugangs-Token nicht erneuern und meldet dann „keine Sitzung“. Die App bleibt trotzdem benutzbar:
 *  Lesen kommt aus dem Offline-Speicher, Schreiben landet in der Warteschlange (lib/offline.ts). */
export function storedSession(): AuthSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(AUTH_KEY) ?? "null");
    return s?.user?.id && s?.refresh_token ? (s as AuthSession) : null;
  } catch { return null; }
}

/** Typische Fehlermeldungen, wenn das Netz fehlt (Safari: „Load failed“, Chrome: „Failed to fetch“). */
export function isNetworkError(e: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const name = (e as { name?: string })?.name ?? "";
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return name === "AuthRetryableFetchError" || /failed to fetch|load failed|networkerror|network request failed|internet connection|timed out|abort/i.test(msg);
}

export async function userId() {
  const { data } = await sb.auth.getSession();
  const id = data.session?.user.id ?? storedSession()?.user.id;
  if (!id) throw new Error("Nicht angemeldet");
  return id;
}

// ---------- Bilder ----------

/** Verkleinert Fotos auf max. 2000 px als JPEG (spart Speicher und mobile Daten). PDFs bleiben unverändert. */
export async function prepareFile(file: File, maxSide = 2000): Promise<{ blob: Blob; mime: string; ext: string }> {
  if (!file.type.startsWith("image/")) {
    const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
    return { blob: file, mime: file.type || "application/octet-stream", ext };
  }
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
    const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Bild konnte nicht verarbeitet werden"))), "image/jpeg", 0.85));
    return { blob, mime: "image/jpeg", ext: "jpg" };
  } catch {
    return { blob: file, mime: file.type, ext: file.name.split(".").pop()?.toLowerCase() || "jpg" };
  }
}

export async function uploadFile(file: File, folder: string, maxSide = 2000) {
  const uid = await userId();
  const { blob, mime, ext } = await prepareFile(file, maxSide);
  const path = `${uid}/${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from("media").upload(path, blob, { contentType: mime });
  if (error) throw new Error(error.message);
  return { path, mime };
}

/** Lädt Fotos hoch und legt Media-Einträge an. Aufnahmedatum: lastModified der Datei (bei Fotos aus der Mediathek meist das Aufnahmedatum). */
export async function addPhotos(files: File[], horseId: string, ref?: { type: string; id: string }) {
  for (const f of files) {
    const { path, mime } = await uploadFile(f, "fotos");
    await must(sb.from("media").insert({
      horse_id: horseId, path, mime,
      taken_at: f.lastModified ? new Date(f.lastModified).toISOString() : null,
      ref_type: ref?.type ?? null, ref_id: ref?.id ?? null,
    }));
  }
}

// Signierte Bild-Links werden auf dem Gerät gemerkt. Offline liefert der Service Worker das Bild
// dann aus dem Zwischenspeicher, auch wenn der Link selbst schon abgelaufen ist.
const URL_KEY = "hufbuch-bildlinks";
const urlCache = new Map<string, { url: string; exp: number }>(
  (() => { try { return JSON.parse(localStorage.getItem(URL_KEY) ?? "[]"); } catch { return []; } })(),
);
function persistUrls() {
  try { localStorage.setItem(URL_KEY, JSON.stringify([...urlCache].slice(-600))); } catch { /* Speicher voll: egal */ }
}
export function clearUrlCache() { urlCache.clear(); localStorage.removeItem(URL_KEY); }
/** Gemerkte Links verwerfen, z. B. weil die Fotos inzwischen nach Immich umgezogen sind. */
export function forgetUrls(paths: string[]) {
  for (const p of paths) urlCache.delete(p);
  persistUrls();
}
export async function signedUrl(path: string): Promise<string> {
  const hit = urlCache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  let url: string;
  try {
    url = (await immichLink(path)) ?? (await storageLink(path));
  } catch (e) {
    if (hit && isNetworkError(e)) return hit.url;
    throw e;
  }
  urlCache.delete(path);
  urlCache.set(path, { url, exp: Date.now() + 1000 * 60 * 60 * 5 });
  persistUrls();
  return url;
}
async function storageLink(path: string) {
  const { data, error } = await sb.storage.from("media").createSignedUrl(path, 60 * 60 * 6);
  if (error) throw error;
  return data.signedUrl;
}

// Fotos, die schon in Immich liegen, liefert die Edge Function "immich". Die Anfragen aller Bilder einer
// Ansicht werden kurz gesammelt, damit nicht jedes Foto einzeln nachfragt.
let batch: { paths: Set<string>; result: Promise<Record<string, string>> } | null = null;
function immichLink(path: string): Promise<string | null> {
  if (!batch || batch.paths.size >= 40) {
    const paths = new Set<string>();
    const mine = { paths, result: new Promise<void>((r) => setTimeout(r, 25)).then(() => {
      if (batch === mine) batch = null;
      return immichLinks([...paths]);
    }) };
    batch = mine;
  }
  batch.paths.add(path);
  return batch.result.then((links) => links[path] ?? null);
}
async function immichLinks(paths: string[]): Promise<Record<string, string>> {
  const { data, error } = await sb.from("immich_photos").select("path").in("path", paths);
  if (error) {
    if (isNetworkError(error)) throw error;
    return {}; // Tabelle noch nicht angelegt: Fotos liegen dann alle im Bucket
  }
  if (!data.length) return {};
  return (await ai<{ links: Record<string, string> }>({ action: "links", paths: data.map((d) => d.path) }, "immich")).links;
}

/** Fotodateien löschen, egal ob sie noch im Bucket oder schon in Immich liegen (dort: Papierkorb). */
export async function removePhotos(paths: string[]) {
  if (!paths.length) return;
  const { data } = await sb.from("immich_photos").select("path").in("path", paths);
  if (data?.length) await ai({ action: "remove", paths: data.map((d) => d.path) }, "immich");
  await sb.storage.from("media").remove(paths);
  forgetUrls(paths);
}

/** "attempt" hochzählen, um nach einem Ladefehler einen frischen Link zu holen. */
export function useSignedUrl(path: string | null | undefined, attempt = 0) {
  const [url, setUrl] = useState<string | null>(path ? urlCache.get(path)?.url ?? null : null);
  useEffect(() => {
    if (!path) { setUrl(null); return; }
    let alive = true;
    signedUrl(path).then((u) => alive && setUrl(u), () => alive && setUrl(null));
    return () => { alive = false; };
  }, [path, attempt]);
  return url;
}

// ---------- KI ----------

export async function ai<T>(body: Record<string, unknown>, fn = "ai"): Promise<T> {
  const { data, error } = await sb.functions.invoke(fn, { body });
  if (error) {
    // Fehlermeldung aus der Funktion lesen, falls vorhanden
    try {
      const ctx = (error as { context?: Response }).context;
      const j = ctx ? await ctx.json() : null;
      if (j?.error) throw new Error(j.error);
    } catch (e) {
      if (e instanceof Error && e.message) throw e;
    }
    throw new Error(error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

// ---------- Hilfen ----------

export const today = () => new Date().toLocaleDateString("sv-SE");
export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "–";
export const fmtEur = (n: number | null | undefined) =>
  n == null ? "–" : n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
export function ageText(birth: string | null) {
  if (!birth) return null;
  const b = new Date(birth), n = new Date();
  let y = n.getFullYear() - b.getFullYear();
  if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) y--;
  return y <= 0 ? "unter 1 Jahr" : y === 1 ? "1 Jahr" : `${y} Jahre`;
}
export function addDays(date: string, days: number) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("sv-SE");
}
export function daysUntil(date: string) {
  return Math.round((new Date(date + "T12:00:00").getTime() - new Date(today() + "T12:00:00").getTime()) / 86400000);
}
