// Hufbuch – Austausch von Dokumenten mit Paperless-ngx.
// Der Homeserver baut jede Verbindung nach außen auf und muss deshalb nicht aus dem Internet erreichbar sein.
// Paperless → App: POST mit Dokument (Workflow-Aktion „Webhook“) legt Datei und offene Rechnung („Zu prüfen“) an.
// App → Paperless: scripts/paperless-abholen.sh holt in der App hochgeladene Rechnungen und Kaufbelege ab:
//   GET               Liste der offenen Dokumente, je Zeile „<id><Tab><Dateiname>“
//   GET  ?datei=<id>  Inhalt eines Dokuments
//   POST ?fertig=<id> als abgeholt vermerken
// Dokumente, die aus Paperless stammen, stehen nie in der Liste.
// Ausrollen mit verify_jwt = false: Paperless meldet sich mit dem Header X-Hufbuch-Token an.
// Secrets: PAPERLESS_TOKEN (mind. 32 Zeichen), PAPERLESS_HORSE_ID (Standard-Tier).
// Optionaler Parameter „tier“: Name eines anderen Tiers derselben Besitzerin, z. B. ein eigener Workflow je Tier.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const MAX_BYTES = 25 * 1024 * 1024;
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const BATCH = 50;

const digest = async (data: BufferSource) => new Uint8Array(await crypto.subtle.digest("SHA-256", data));
const sha256 = (text: string) => digest(new TextEncoder().encode(text));
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
/** Vergleicht über die Hashes, damit die Antwortzeit nichts über das Token verrät. */
async function sameToken(given: string, expected: string) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Macht aus freiem Text einen Baustein für Dateinamen, ohne Pfadzeichen und Steuerzeichen. */
const namePart = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60).replace(/^-+|-+$/g, "");

/** Offene Dokumente aus der App. Neue bekommen dabei eine feste Abhol-ID. */
async function pending(admin: SupabaseClient, userId: string) {
  const [inv, buy] = await Promise.all([
    admin.from("invoices").select("file_path, invoice_date, practice, created_at, horses(name)")
      .eq("user_id", userId).not("file_path", "like", `${userId}/paperless/%`).order("created_at", { ascending: false }),
    admin.from("feed_purchases").select("receipt_path, date, item, horses(name)")
      .eq("user_id", userId).not("receipt_path", "is", null).order("created_at", { ascending: false }),
  ]);
  if (inv.error) throw inv.error;
  if (buy.error) throw buy.error;
  // deno-lint-ignore no-explicit-any
  const horseName = (row: any) => row.horses?.name ?? "Stall";
  const names = new Map<string, string[]>();
  for (const r of inv.data) names.set(r.file_path, [r.invoice_date ?? r.created_at.slice(0, 10), horseName(r), `Rechnung ${r.practice ?? ""}`]);
  for (const r of buy.data) names.set(r.receipt_path, [r.date, horseName(r), `Beleg ${r.item}`]);
  if (!names.size) return [];

  const { error: addErr } = await admin.from("paperless_exports")
    .upsert([...names.keys()].map((file_path) => ({ user_id: userId, file_path })), { onConflict: "file_path", ignoreDuplicates: true });
  if (addErr) throw addErr;
  const { data: open, error } = await admin.from("paperless_exports").select("id, file_path")
    .eq("user_id", userId).is("done_at", null).order("created_at");
  if (error) throw error;
  // Zeilen ohne Eintrag gehören zu Dokumenten, die in der App inzwischen gelöscht wurden.
  return open.filter((e) => names.has(e.file_path)).slice(0, BATCH).map((e) => {
    const ext = e.file_path.split(".").pop();
    const name = [...names.get(e.file_path)!.map(namePart), e.id.slice(0, 8)].join("_");
    return { id: e.id as string, name: `${name}.${ext}` };
  });
}

async function download(admin: SupabaseClient, userId: string, id: string) {
  const { data: row, error } = await admin.from("paperless_exports").select("file_path").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!row) return json({ error: "Dokument nicht gefunden" }, 404);
  const { data: blob, error: dlErr } = await admin.storage.from("media").download(row.file_path);
  if (dlErr) throw dlErr;
  const bytes = await blob.arrayBuffer();
  // Vor der Auslieferung merken: Paperless kann das Dokument sofort zurückschicken.
  const { error: upErr } = await admin.from("paperless_exports").update({ sha256: hex(await digest(bytes)) }).eq("id", id);
  if (upErr) throw upErr;
  return new Response(bytes, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
}

/** Stammt die Datei aus der App und ist dort noch vorhanden? Dann nicht ein zweites Mal anlegen. */
async function fromApp(admin: SupabaseClient, userId: string, bytes: ArrayBuffer) {
  const { data, error } = await admin.from("paperless_exports").select("file_path").eq("user_id", userId).eq("sha256", hex(await digest(bytes)));
  if (error) throw error;
  const paths = data.map((e) => e.file_path);
  if (!paths.length) return false;
  const [inv, buy] = await Promise.all([
    admin.from("invoices").select("id").in("file_path", paths).limit(1),
    admin.from("feed_purchases").select("id").in("receipt_path", paths).limit(1),
  ]);
  if (inv.error) throw inv.error;
  if (buy.error) throw buy.error;
  return inv.data.length + buy.data.length > 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "Nur GET und POST" }, 405);
  try {
    const token = Deno.env.get("PAPERLESS_TOKEN") ?? "";
    const horseId = Deno.env.get("PAPERLESS_HORSE_ID") ?? "";
    if (token.length < 32 || !horseId) return json({ error: "Paperless-Empfang ist noch nicht eingerichtet" }, 503);
    if (!(await sameToken(req.headers.get("X-Hufbuch-Token") ?? "", token))) return json({ error: "Nicht erlaubt" }, 401);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: main, error: mainErr } = await admin.from("horses").select("id, user_id").eq("id", horseId).maybeSingle();
    if (mainErr) throw mainErr;
    if (!main) return json({ error: "Tier nicht gefunden" }, 503);

    const query = new URL(req.url).searchParams;
    const exportId = query.get(req.method === "GET" ? "datei" : "fertig");
    if (exportId !== null && !UUID.test(exportId)) return json({ error: "Ungültige ID" }, 400);
    if (req.method === "GET") {
      if (exportId) return await download(admin, main.user_id, exportId);
      const lines = (await pending(admin, main.user_id)).map((e) => `${e.id}\t${e.name}\n`);
      return new Response(lines.join(""), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    }
    if (exportId) {
      const { data: done, error } = await admin.from("paperless_exports").update({ done_at: new Date().toISOString() })
        .eq("id", exportId).eq("user_id", main.user_id).select("id");
      if (error) throw error;
      return done.length ? json({ ok: true }) : json({ error: "Dokument nicht gefunden" }, 404);
    }

    if (Number(req.headers.get("Content-Length") ?? 0) > MAX_BYTES + 100_000) return json({ error: "Datei zu groß" }, 413);

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    const docId = String(form?.get("id") ?? "").trim();
    const tier = String(form?.get("tier") ?? "").trim();
    if (!(file instanceof File) || !/^\d{1,12}$/.test(docId)) return json({ error: "Datei oder Dokument-ID fehlt" }, 400);
    if (file.size > MAX_BYTES) return json({ error: "Datei zu groß" }, 413);
    const ext = TYPES[file.type];
    if (!ext) return json({ error: "Nur PDF, JPEG, PNG und WebP" }, 415);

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

    const bytes = await file.arrayBuffer();
    if (await fromApp(admin, main.user_id, bytes)) return json({ ok: true, neu: false, aus_app: true });

    const { error: upErr } = await admin.storage.from("media").upload(path, bytes, { contentType: file.type, upsert: true });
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
