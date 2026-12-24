// Hufbuch – Fotoablage in Immich auf dem Heimserver.
// Die App lädt Fotos wie bisher in den Bucket "media". Von dort zieht diese Funktion sie nach Immich um
// und löscht die Kopie im Bucket erst, wenn Immich das Foto mit gleicher Prüfsumme bestätigt hat.
// Ist der Heimserver aus, bleibt das Foto im Bucket und zieht beim nächsten Mal um.
//
// Secrets: IMMICH_URL (Adresse des Foto-Zugangs, https), IMMICH_API_KEY, IMMICH_GATE_TOKEN (Schlüssel des Foto-Zugangs).
// Ausrollen mit verify_jwt = false: Bilder werden über signierte Links geladen, alles andere prüft die Anmeldung selbst.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { decodeBase64, encodeBase64 } from "jsr:@std/encoding@1/base64";
import { encodeHex } from "jsr:@std/encoding@1/hex";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALBUM = "Hufbuch";
const BATCH = 8;
const LINK_SECONDS = 60 * 60 * 6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// ---------- Immich ----------

const immichUrl = () => (Deno.env.get("IMMICH_URL") ?? "").trim().replace(/\/+$/, "").replace(/\/api$/, "");
const immichKey = () => (Deno.env.get("IMMICH_API_KEY") ?? "").trim();
const configured = () => !!immichUrl() && !!immichKey();

/** Der Heimserver ist nicht erreichbar. Kein Fehler am Foto, später noch einmal versuchen. */
class Unreachable extends Error {}

async function immich(path: string, init: RequestInit = {}, timeout = 25000) {
  let res: Response;
  try {
    res = await fetch(`${immichUrl()}/api${path}`, {
      ...init,
      headers: { "x-api-key": immichKey(), "X-Hufbuch-Token": (Deno.env.get("IMMICH_GATE_TOKEN") ?? "").trim(), Accept: "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    console.error("Immich nicht erreichbar", path, e);
    throw new Unreachable("Immich ist gerade nicht erreichbar.");
  }
  if (!res.ok) {
    const text = (await res.text().catch(() => "")).slice(0, 300);
    console.error("Immich", res.status, path, text);
    if (res.status >= 502 && res.status <= 504) throw new Unreachable("Immich ist gerade nicht erreichbar.");
    if (res.status === 401) throw new Error("Immich lehnt den API-Schlüssel ab.");
    if (res.status === 403) throw new Error("Dem Immich-API-Schlüssel fehlt eine Berechtigung.");
    throw new Error(`Immich antwortet mit Fehler ${res.status}.`);
  }
  return res;
}
const sendJson = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Album "Hufbuch" suchen oder anlegen. */
async function albumId(): Promise<string> {
  const albums: { id: string; albumName: string }[] = await (await immich("/albums")).json();
  const hit = albums.find((a) => a.albumName === ALBUM);
  if (hit) return hit.id;
  return (await (await immich("/albums", sendJson("POST", { albumName: ALBUM, description: "Fotos aus der App Hufbuch" }))).json()).id;
}

// ---------- signierte Bild-Links ----------

async function sign(text: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SERVICE_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return encodeHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`hufbuch-foto:${text}`))));
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function photoLink(asset: string, seconds: number) {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  return `${Deno.env.get("PUBLIC_URL") ?? SUPABASE_URL}/functions/v1/immich/foto/${asset}?exp=${exp}&sig=${await sign(`${asset}.${exp}`)}`;
}

async function servePhoto(asset: string, q: URLSearchParams) {
  const exp = Number(q.get("exp"));
  if (!UUID.test(asset) || !Number.isFinite(exp) || !same(q.get("sig") ?? "", await sign(`${asset}.${q.get("exp")}`))) return json({ error: "Ungültiger Link" }, 403);
  if (exp * 1000 <= Date.now()) return json({ error: "Link abgelaufen" }, 403);
  const res = await immich(`/assets/${asset}/original`, { headers: { Accept: "image/*" } });
  const type = res.headers.get("Content-Type") ?? "";
  if (!type.startsWith("image/") || type.includes("svg")) return json({ error: "Kein Foto" }, 415);
  return new Response(res.body, { headers: { ...cors, "Content-Type": type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}

async function links(userId: string, paths: string[], seconds: number) {
  const { data, error } = await admin.from("immich_photos").select("path, asset_id").eq("user_id", userId).is("delete_requested_at", null).in("path", paths);
  if (error) throw error;
  const out: Record<string, string> = {};
  for (const r of data ?? []) out[r.path] = await photoLink(r.asset_id, seconds);
  return out;
}

// ---------- Umzug ----------

type Waiting = { path: string; mime: string | null; taken_at: string; ref_type: string | null; caption: string | null; horse: string; total: number };
const KIND: Record<string, string> = { hoof_check: "Huf-Check", body_check: "Check", hoof: "Hufpflege", session: "Tagebuch" };

function fileName(w: Waiting) {
  const ext = w.path.split(".").pop()!.toLowerCase();
  const parts = ["Hufbuch", w.horse, KIND[w.ref_type ?? ""] ?? "Foto", w.caption, w.taken_at.slice(0, 10), w.path.split("/").pop()!.slice(0, 8)];
  return parts.filter(Boolean).join("_").replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 150) + "." + ext;
}

async function moveOne(userId: string, w: Waiting) {
  const { data: file, error } = await admin.storage.from("media").download(w.path);
  if (error || !file) throw new Error("Foto liegt nicht im Zwischenspeicher.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const taken = new Date(w.taken_at).toISOString();
  const form = new FormData();
  form.append("assetData", new Blob([bytes], { type: w.mime ?? "image/jpeg" }), fileName(w));
  form.append("fileCreatedAt", taken);
  form.append("fileModifiedAt", taken);
  form.append("filename", fileName(w));
  // Bis Immich 2 Pflicht, ab Immich 3 ohne Bedeutung.
  form.append("deviceAssetId", w.path);
  form.append("deviceId", "hufbuch");
  form.append("metadata", "[]");
  const up: { id: string; status: string } = await (await immich("/assets", { method: "POST", body: form }, 60000)).json();

  const info: { checksum: string; isTrashed: boolean } = await (await immich(`/assets/${up.id}`)).json();
  const sha1 = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  if (encodeBase64(sha1) !== encodeBase64(decodeBase64(info.checksum))) throw new Error("Das Foto kam in Immich nicht vollständig an.");
  // Dasselbe Foto wurde früher gelöscht und jetzt wieder hinzugefügt: aus dem Papierkorb holen.
  if (info.isTrashed) await immich("/trash/restore/assets", sendJson("POST", { ids: [up.id] }));

  const { error: e2 } = await admin.from("immich_photos").upsert(
    { path: w.path, user_id: userId, asset_id: up.id, owned: up.status === "created" || info.isTrashed }, { onConflict: "path", ignoreDuplicates: true });
  if (e2) throw e2;
  await dropCopy(w.path);
  return up.id;
}

/** Kopie im Bucket entfernen, nachdem das Foto sicher in Immich liegt. */
async function dropCopy(path: string) {
  const { error } = await admin.storage.from("media").remove([path]);
  if (error) { console.error("Kopie nicht entfernt", path, error); return; }
  await admin.from("immich_photos").update({ moved_at: new Date().toISOString() }).eq("path", path);
}

async function sync(userId: string) {
  const { data, error } = await admin.rpc("immich_waiting", { p_user: userId, p_limit: BATCH });
  if (error) throw error;
  const list = (data ?? []) as Waiting[];
  const total = Number(list[0]?.total ?? 0);
  if (!configured()) return { configured: false, moved: [], waiting: total, problem: null };

  const moved: string[] = [], ids: string[] = [];
  let problem: string | null = null;
  try {
    for (const w of list) {
      try {
        ids.push(await moveOne(userId, w));
        moved.push(w.path);
      } catch (e) {
        if (e instanceof Unreachable) throw e;
        console.error("Umzug", w.path, e);
        problem = e instanceof Error ? e.message : "Ein Foto konnte nicht übertragen werden.";
      }
    }
    // Das Album ist nur eine Ordnungshilfe. Klappt es nicht, liegen die Fotos trotzdem sicher in Immich.
    if (ids.length) {
      try { await immich(`/albums/${await albumId()}/assets`, sendJson("PUT", { ids })); }
      catch (e) { console.error("Album", e); }
    }
    // Aufräumen: übrig gebliebene Kopien und nachzuholende Löschungen
    const { data: rest } = await admin.from("immich_photos").select("path").eq("user_id", userId).is("moved_at", null).limit(50);
    for (const r of rest ?? []) await dropCopy(r.path);
    const { data: del } = await admin.from("immich_photos").select("path").eq("user_id", userId).not("delete_requested_at", "is", null).limit(50);
    if (del?.length) await removeFromImmich(userId, del.map((d) => d.path));
  } catch (e) {
    problem = e instanceof Error ? e.message : "Immich ist gerade nicht erreichbar.";
  }
  return { configured: true, moved, waiting: total - moved.length, problem };
}

// ---------- Löschen ----------

/** In Immich landet das Foto im Papierkorb und lässt sich dort noch wiederherstellen. */
async function removeFromImmich(userId: string, paths: string[]) {
  const { data: rows, error } = await admin.from("immich_photos").select("path, asset_id, owned").eq("user_id", userId).in("path", paths);
  if (error) throw error;
  for (const r of rows ?? []) {
    const { count } = await admin.from("immich_photos").select("path", { count: "exact", head: true }).eq("asset_id", r.asset_id).neq("path", r.path);
    if (r.owned && !count) await immich("/assets", sendJson("DELETE", { ids: [r.asset_id], force: false }));
    await admin.from("immich_photos").delete().eq("path", r.path);
  }
}

async function remove(userId: string, paths: string[]) {
  // Erst vormerken: Ist der Heimserver aus, holt der nächste Abgleich das Löschen nach.
  const { error } = await admin.from("immich_photos").update({ delete_requested_at: new Date().toISOString() }).eq("user_id", userId).in("path", paths);
  if (error) throw error;
  if (!configured()) return { ok: true, later: true };
  try { await removeFromImmich(userId, paths); return { ok: true, later: false }; }
  catch (e) { console.error("Löschen später", e); return { ok: true, later: true }; }
}

// ---------- Anfragen ----------

async function status(userId: string) {
  const { data } = await admin.rpc("immich_waiting", { p_user: userId, p_limit: 1 });
  const { count } = await admin.from("immich_photos").select("path", { count: "exact", head: true }).eq("user_id", userId).is("delete_requested_at", null);
  const base = { configured: configured(), stored: count ?? 0, waiting: Number(data?.[0]?.total ?? 0) };
  if (!base.configured) return { ...base, ok: false, problem: null };
  try { await immich("/albums", {}, 8000); return { ...base, ok: true, problem: null }; }
  catch (e) { return { ...base, ok: false, problem: e instanceof Error ? e.message : String(e) }; }
}

const cleanPaths = (p: unknown, userId: string) =>
  (Array.isArray(p) ? p : []).filter((x): x is string => typeof x === "string" && x.startsWith(`${userId}/`) && !x.includes("..")).slice(0, 60);

async function caller(req: Request, sb: SupabaseClient) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token && same(token, SERVICE_KEY)) return "service" as const;
  const { data: { user } } = await sb.auth.getUser(token);
  return user?.id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = new URL(req.url);
    if (req.method === "GET") {
      const m = url.pathname.match(/\/foto\/([0-9a-f-]{36})$/);
      return m ? await servePhoto(m[1], url.searchParams) : json({ error: "Nicht gefunden" }, 404);
    }
    if (req.method !== "POST") return json({ error: "Nur GET und POST" }, 405);

    const who = await caller(req, admin);
    if (!who) return json({ error: "Nicht angemeldet" }, 401);
    const body = await req.json().catch(() => ({}));

    // Aufruf aus der Funktion "freigabe": kurzlebige Links für eine geprüfte Freigabe.
    if (who === "service") {
      if (body.action !== "links" || !UUID.test(body.user_id ?? "")) return json({ error: "Unbekannte Aktion" }, 400);
      return json({ links: await links(body.user_id, cleanPaths(body.paths, body.user_id), 60 * 15) });
    }
    switch (body.action) {
      case "status": return json(await status(who));
      case "sync": return json(await sync(who));
      case "links": return json({ links: await links(who, cleanPaths(body.paths, who), LINK_SECONDS) });
      case "remove": return json(await remove(who, cleanPaths(body.paths, who)));
      default: return json({ error: "Unbekannte Aktion" }, 400);
    }
  } catch (e) {
    console.error(e);
    const msg = e instanceof Unreachable ? e.message : "Die Fotoablage hat gerade ein Problem.";
    return json({ error: msg }, e instanceof Unreachable ? 503 : 500);
  }
});
