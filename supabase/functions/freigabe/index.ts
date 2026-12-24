// Hufbuch – Freigabelink öffnen (ohne Anmeldung, z. B. für Tierarzt oder Hufschmied).
// Bekommt den geheimen Teil des Links, sucht dessen SHA-256-Hash und liefert Text und kurzlebige
// Bild-Links (15 Minuten). Abgelaufene oder beendete Freigaben sind sofort nicht mehr abrufbar.
// Ausrollen mit verify_jwt = false, da Empfänger kein Hufbuch-Konto haben.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Fotos, die schon in Immich liegen, liefert die Funktion "immich" über eigene kurzlebige Links (15 Minuten). */
async function immichLinks(userId: string, paths: string[]): Promise<Record<string, string>> {
  try {
    const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/immich`, {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "links", user_id: userId, paths }),
      signal: AbortSignal.timeout(10000),
    });
    return res.ok ? (await res.json()).links ?? {} : {};
  } catch (e) {
    console.error("Immich-Links", e);
    return {};
  }
}

const GONE = "Dieser Link ist abgelaufen oder wurde beendet. Bitte frag nach einem neuen Link.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Nur POST" }, 405);
  try {
    const { token } = await req.json().catch(() => ({}));
    // 32 Zufallsbytes als base64url = 43 Zeichen. Alles andere gar nicht erst nachschlagen.
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return json({ error: GONE }, 404);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: s, error } = await admin
      .from("shares")
      .select("id, user_id, horse_id, title, body, media_paths, expires_at, revoked_at, created_at")
      .eq("token_hash", await sha256(token))
      .maybeSingle();
    if (error) throw error;
    if (!s || s.revoked_at || new Date(s.expires_at).getTime() <= Date.now()) return json({ error: GONE }, 404);

    const { data: horse } = await admin.from("horses").select("name, breed").eq("id", s.horse_id).eq("user_id", s.user_id).maybeSingle();

    // Nur Dateien aus dem Ordner der Besitzerin ausliefern.
    const paths = (s.media_paths as string[]).filter((p) => p.startsWith(`${s.user_id}/`) && !p.includes(".."));
    let images: { url: string }[] = [];
    if (paths.length) {
      const { data: signed, error: e2 } = await admin.storage.from("media").createSignedUrls(paths, 60 * 15);
      if (e2) throw e2;
      const byPath = new Map((signed ?? []).filter((x) => x.signedUrl && !x.error).map((x) => [x.path, x.signedUrl]));
      const moved = paths.filter((p) => !byPath.get(p));
      if (moved.length) for (const [p, url] of Object.entries(await immichLinks(s.user_id, moved))) byPath.set(p, url);
      images = paths.filter((p) => byPath.get(p)).map((p) => ({ url: byPath.get(p)! }));
    }
    await admin.rpc("share_viewed", { p_id: s.id });

    return json({
      title: s.title, body: s.body, horse: horse?.name ?? null, breed: horse?.breed ?? null,
      created_at: s.created_at, expires_at: s.expires_at, images,
    });
  } catch (e) {
    console.error(e);
    return json({ error: "Die Freigabe konnte gerade nicht geladen werden. Bitte später noch einmal versuchen." }, 500);
  }
});
