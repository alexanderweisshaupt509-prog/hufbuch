// Offline-Speichern: Einträge landen zuerst in einer Warteschlange auf dem iPhone (IndexedDB, auch Fotos)
// und werden übertragen, sobald wieder Netz da ist. Jede Zeile bekommt ihre ID schon auf dem Gerät,
// deshalb ist eine Übertragung beliebig oft wiederholbar, ohne doppelte Einträge zu erzeugen.
import { useEffect, useState } from "react";
import { isNetworkError, prepareFile, refreshAll, sb, userId } from "./supabase";
import { updateSkillsAfterSession } from "./progress";
import { syncImmich } from "./immich";

export type Op = { table: string; op: "insert" | "update"; row: Record<string, unknown> };
export type QueuedPhoto = { path: string; blob: Blob; mime: string; media: Record<string, unknown> | null };
export type Job = {
  id: string;
  label: string;
  horseId: string | null;
  createdAt: number;
  ops: Op[];
  photos: QueuedPhoto[];
  /** Nach dem Übertragen „Können“-Status neu berechnen (Training). */
  skillsFor?: string;
  /** Für die Anzeige im Tagebuch, solange der Eintrag noch nicht übertragen ist. */
  preview?: { date: string; text: string | null };
  error?: string | null;
};

// ---------- IndexedDB ----------

const DB_NAME = "hufbuch-offline", STORE = "outbox";
let dbp: Promise<IDBDatabase> | null = null;
function db() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => res(req.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error ?? new Error("Speichern auf dem Gerät abgebrochen"));
  });
}
const putJob = (j: Job) => tx("readwrite", (s) => s.put(j)).then(changed);
const delJob = (id: string) => tx("readwrite", (s) => s.delete(id)).then(changed);
export const pendingJobs = () => tx<Job[]>("readonly", (s) => s.getAll() as IDBRequest<Job[]>).then((l) => l.sort((a, b) => a.createdAt - b.createdAt));
export async function clearQueue() { await tx("readwrite", (s) => s.clear()); changed(); }

// ---------- Ereignisse für die Oberfläche ----------

const listeners = new Set<() => void>();
function changed() { listeners.forEach((l) => l()); }

/** Liste der noch nicht übertragenen Einträge, aktualisiert sich selbst. */
export function usePending() {
  const [jobs, setJobs] = useState<Job[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => pendingJobs().then((j) => alive && setJobs(j), () => {});
    load();
    listeners.add(load);
    return () => { alive = false; listeners.delete(load); };
  }, []);
  return jobs;
}

type ToastFn = (msg: string) => void;
const toastListeners = new Set<ToastFn>();
export function onToast(fn: ToastFn) { toastListeners.add(fn); return () => { toastListeners.delete(fn); }; }
export function toast(msg: string) { toastListeners.forEach((f) => f(msg)); }

// ---------- Vorbereiten ----------

/** Fotos verkleinern und mit fertigem Speicherpfad versehen, damit sie auch ohne Netz in die Warteschlange passen. */
export async function queuePhotos(files: File[], folder: string, media: { horseId: string; refType?: string; refId?: string } | null, maxSide = 2000): Promise<QueuedPhoto[]> {
  const uid = await userId();
  const out: QueuedPhoto[] = [];
  for (const f of files) {
    const { blob, mime, ext } = await prepareFile(f, maxSide);
    const path = `${uid}/${folder}/${crypto.randomUUID()}.${ext}`;
    out.push({
      path, blob, mime,
      media: media && {
        id: crypto.randomUUID(), horse_id: media.horseId, path, mime,
        taken_at: f.lastModified ? new Date(f.lastModified).toISOString() : null,
        ref_type: media.refType ?? null, ref_id: media.refId ?? null,
      },
    });
  }
  return out;
}

// ---------- Übertragen ----------

async function run(job: Job): Promise<string[]> {
  for (const o of job.ops) {
    const q = o.op === "insert"
      ? sb.from(o.table).upsert(o.row, { onConflict: "id", ignoreDuplicates: true })
      : sb.from(o.table).update(o.row).eq("id", o.row.id as string);
    const { error } = await q;
    if (error) throw error;
  }
  for (const p of job.photos) {
    const { error } = await sb.storage.from("media").upload(p.path, p.blob, { contentType: p.mime, upsert: true });
    if (error) throw error;
    if (p.media) {
      const { error: e2 } = await sb.from("media").upsert(p.media, { onConflict: "id", ignoreDuplicates: true });
      if (e2) throw e2;
    }
  }
  return job.skillsFor ? await updateSkillsAfterSession(job.skillsFor) : [];
}

const running = new Set<string>();
async function runOnce(job: Job) {
  if (running.has(job.id)) return [];
  running.add(job.id);
  try { const r = await run(job); await delJob(job.id); if (job.photos.length) void syncImmich(); return r; } finally { running.delete(job.id); }
}

const msgOf = (e: unknown) => (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e));

/**
 * Speichert einen Eintrag. Mit Netz wird sofort übertragen. Ohne Netz, bei Funkloch oder wenn es länger
 * als ein paar Sekunden dauert, bleibt der Eintrag sicher auf dem Gerät und wird später übertragen.
 * Fehler, die nichts mit dem Netz zu tun haben (z. B. ungültige Eingabe), werden wie bisher gemeldet.
 */
export type SaveResult = { status: "gespeichert" | "wartet"; newlySafe: string[] };
export async function saveEntry(j: Omit<Job, "id" | "createdAt">): Promise<SaveResult> {
  const wartet: SaveResult = { status: "wartet", newlySafe: [] };
  const job: Job = { ...j, id: crypto.randomUUID(), createdAt: Date.now(), error: null };
  await putJob(job); // zuerst auf dem Gerät sichern, dann senden
  if (!navigator.onLine) { toast(OFFLINE_MSG); return wartet; }
  let late = false;
  const attempt = runOnce(job).then((newlySafe) => {
    if (late) { refreshAll(); toast("Eintrag übertragen."); }
    return newlySafe;
  });
  // Läuft die Übertragung im Hintergrund weiter, werden spätere Fehler am Eintrag vermerkt.
  attempt.catch((e) => { if (late && !isNetworkError(e)) void putJob({ ...job, error: msgOf(e) }); });
  const slow = new Promise<"langsam">((r) => setTimeout(() => r("langsam"), 12000));
  try {
    const r = await Promise.race([attempt, slow]);
    if (r === "langsam") { late = true; toast("Langsames Netz – der Eintrag ist auf dem iPhone gesichert und wird im Hintergrund übertragen."); return wartet; }
    return { status: "gespeichert", newlySafe: r };
  } catch (e) {
    if (isNetworkError(e)) { toast(OFFLINE_MSG); return wartet; }
    await delJob(job.id);
    throw new Error(msgOf(e));
  }
}
const OFFLINE_MSG = "Ohne Netz gespeichert. Der Eintrag wird übertragen, sobald das iPhone wieder Empfang hat.";

let flushing: Promise<void> | null = null;
/** Alle wartenden Einträge der Reihe nach übertragen. Bricht beim ersten Netzfehler ab. */
export function flush(): Promise<void> {
  flushing ??= (async () => {
    let done = 0;
    try {
      if (!navigator.onLine) return;
      for (const job of await pendingJobs()) {
        if (running.has(job.id)) continue;
        try {
          await runOnce(job);
          done++;
        } catch (e) {
          if (isNetworkError(e)) break;
          await putJob({ ...job, error: msgOf(e) });
        }
      }
    } finally {
      flushing = null;
      if (done) {
        refreshAll();
        toast(done === 1 ? "1 Eintrag von unterwegs wurde übertragen." : `${done} Einträge von unterwegs wurden übertragen.`);
      }
    }
  })();
  return flushing;
}

export async function discardJob(id: string) { await delJob(id); }

/** Einmal beim App-Start aufrufen: überträgt bei Netz, beim Zurückkehren in die App und regelmäßig. */
export function startSync() {
  const go = () => { void flush(); };
  go();
  void syncImmich();
  addEventListener("online", go);
  let last = Date.now();
  const vis = () => {
    if (document.visibilityState !== "visible") return;
    go();
    // Fotos nachholen, die beim letzten Mal nicht nach Immich konnten
    if (Date.now() - last > 60000) { last = Date.now(); void syncImmich(); }
  };
  document.addEventListener("visibilitychange", vis);
  const t = setInterval(go, 30000);
  return () => { removeEventListener("online", go); document.removeEventListener("visibilitychange", vis); clearInterval(t); };
}

/** Speicher auf dem Gerät anfragen, damit iOS die Warteschlange nicht bei Platzmangel leert. */
export function askPersistentStorage() {
  try { void navigator.storage?.persist?.(); } catch { /* nicht unterstützt */ }
}
