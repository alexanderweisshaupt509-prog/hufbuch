// Hufbuch – Empfang von Dokumenten aus Paperless-ngx (Workflow-Aktion „Webhook“ mit angehängtem Dokument).
// Der Homeserver baut die Verbindung nach außen auf und muss deshalb nicht aus dem Internet erreichbar sein.
// Die Funktion legt nur die Datei und eine offene Rechnung („Zu prüfen“) an, sie liest und liefert keine Daten.
// Ausrollen mit verify_jwt = false: Paperless meldet sich mit dem Header X-Hufbuch-Token an.
// Secrets: PAPERLESS_TOKEN (mind. 32 Zeichen), PAPERLESS_HORSE_ID (Standard-Tier).
// Optionaler Parameter „tier“: Name eines anderen Tiers derselben Besitzerin, z. B. ein eigener Workflow je Tier.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const MAX_BYTES = 25 * 1024 * 1024;
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}
/** Vergleicht über die Hashes, damit die Antwortzeit nichts über das Token verrät. */
async function sameToken(given: string, expected: string) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Nur POST" }, 405);
  try {
    const token = Deno.env.get("PAPERLESS_TOKEN") ?? "";
    const horseId = Deno.env.get("PAPERLESS_HORSE_ID") ?? "";
    if (token.length < 32 || !horseId) return json({ error: "Paperless-Empfang ist noch nicht eingerichtet" }, 503);
    if (!(await sameToken(req.headers.get("X-Hufbuch-Token") ?? "", token))) return json({ error: "Nicht erlaubt" }, 401);
    if (Number(req.headers.get("Content-Length") ?? 0) > MAX_BYTES + 100_000) return json({ error: "Datei zu groß" }, 413);

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    const docId = String(form?.get("id") ?? "").trim();
    const tier = String(form?.get("tier") ?? "").trim();
    if (!(file instanceof File) || !/^\d{1,12}$/.test(docId)) return json({ error: "Datei oder Dokument-ID fehlt" }, 400);
    if (file.size > MAX_BYTES) return json({ error: "Datei zu groß" }, 413);
    const ext = TYPES[file.type];
    if (!ext) return json({ error: "Nur PDF, JPEG, PNG und WebP" }, 415);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: main, error: mainErr } = await admin.from("horses").select("id, user_id").eq("id", horseId).maybeSingle();
    if (mainErr) throw mainErr;
    if (!main) return json({ error: "Tier nicht gefunden" }, 503);
    let horse = main;
    if (tier) {
      const { data: all, error: allErr } = await admin.from("horses").select("id, user_id, name").eq("user_id", main.user_id);
      if (allErr) throw allErr;
      const hits = (all ?? []).filter((h) => h.name.trim().toLowerCase() === tier.toLowerCase());
      // Lieber ablehnen als beim falschen Tier ablegen.
      if (hits.length !== 1) return json({ error: hits.length ? "Tiername ist nicht eindeutig" : "Tier nicht gefunden" }, 422);
      horse = hits[0];
    }

    // Fester Pfad je Dokument und Tier: erneutes Senden legt nichts doppelt an.
    const folder = horse.id === main.id ? "paperless" : `paperless/${horse.id}`;
    const path = `${horse.user_id}/${folder}/${docId}.${ext}`;
    const { data: known, error: knownErr } = await admin.from("invoices").select("id").eq("file_path", path).limit(1);
    if (knownErr) throw knownErr;
    if (known?.length) return json({ ok: true, invoice_id: known[0].id, neu: false });

    const { error: upErr } = await admin.storage.from("media").upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: true });
    if (upErr) throw upErr;
    const { data: inv, error: insErr } = await admin.from("invoices")
      .insert({ user_id: horse.user_id, horse_id: horse.id, file_path: path, mime: file.type }).select("id").single();
    if (insErr) throw insErr;
    return json({ ok: true, invoice_id: inv.id, neu: true });
  } catch (e) {
    console.error(e);
    return json({ error: "Speichern fehlgeschlagen" }, 500);
  }
});
