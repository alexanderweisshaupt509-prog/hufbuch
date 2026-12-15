// Hufbuch – KI-Funktionen: Rechnungsscan, Chat zur Historie, Musteranalyse.
// Der Anthropic-API-Key liegt nur hier als Secret ANTHROPIC_API_KEY.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const MODEL = "claude-opus-5-5";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

const nullable = (type: string) => ({ type: [type, "null"] });

const INVOICE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "art", "datum", "praxis", "tierarzt", "tier_name", "anlass", "diagnose",
    "leistungen", "medikamente", "hufpflege_massnahmen", "betrag_brutto",
    "mwst", "naechster_termin", "zusammenfassung",
  ],
  properties: {
    art: { type: "string", enum: ["tierarzt", "hufpflege", "sonstiges"] },
    datum: { ...nullable("string"), description: "Rechnungs- oder Behandlungsdatum, Format YYYY-MM-DD" },
    praxis: nullable("string"),
    tierarzt: nullable("string"),
    tier_name: nullable("string"),
    anlass: { ...nullable("string"), description: "Kurz: Routine, Impfung, Zahnkontrolle, Lahmheit, Kolik, Verletzung, Hufbearbeitung ..." },
    diagnose: nullable("string"),
    leistungen: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["bezeichnung", "betrag"],
        properties: { bezeichnung: { type: "string" }, betrag: nullable("number") },
      },
    },
    medikamente: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "dosis", "dauer"],
        properties: { name: { type: "string" }, dosis: nullable("string"), dauer: nullable("string") },
      },
    },
    hufpflege_massnahmen: { type: "array", items: { type: "string" } },
    betrag_brutto: nullable("number"),
    mwst: nullable("number"),
    naechster_termin: { ...nullable("string"), description: "YYYY-MM-DD, falls genannt" },
    zusammenfassung: { type: "string", description: "Ein Satz auf Deutsch, was gemacht wurde" },
  },
};

const DISCLAIMER =
  "Du bist kein Tierarzt und stellst keine Diagnosen. Bei akuten Anzeichen wie Kolik, starker Lahmheit, " +
  "Hufrehe-Verdacht, Fieber oder Verletzungen sagst du klar: sofort den Tierarzt anrufen.";

function anthropic() {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) throw new Error("ANTHROPIC_API_KEY fehlt. Bitte in Supabase unter Edge Functions > Secrets eintragen.");
  return new Anthropic({ apiKey: key });
}

async function createMessage(params: Record<string, unknown>) {
  const client = anthropic();
  // deno-lint-ignore no-explicit-any
  const res: any = await (client.beta.messages as any).create({
    model: MODEL,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    ...params,
  });
  if (res.stop_reason === "refusal") throw new Error("Die KI hat die Anfrage abgelehnt.");
  return res;
}

function textOf(res: { content: Array<{ type: string; text?: string }> }) {
  return res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
}

async function scanInvoice(sb: SupabaseClient, invoiceId: string) {
  const { data: inv, error } = await sb.from("invoices").select("*").eq("id", invoiceId).single();
  if (error || !inv) throw new Error("Rechnung nicht gefunden");
  const { data: file, error: dlErr } = await sb.storage.from("media").download(inv.file_path);
  if (dlErr || !file) throw new Error("Datei konnte nicht geladen werden");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const b64 = encodeBase64(bytes);
  const mime = inv.mime || file.type || "image/jpeg";
  const block = mime === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } }
    : { type: "image", source: { type: "base64", media_type: mime, data: b64 } };

  const res = await createMessage({
    max_tokens: 16000,
    output_config: { effort: "medium", format: { type: "json_schema", schema: INVOICE_SCHEMA } },
    system:
      "Du liest deutsche Rechnungen von Tierärzten, Hufschmieden und Hufpflegern für Pferde und Ponys aus. " +
      "Übernimm nur, was auf dem Dokument steht. Fehlende Angaben sind null. Beträge als Zahl in Euro. " +
      "Daten im Format YYYY-MM-DD.",
    messages: [{ role: "user", content: [block, { type: "text", text: "Lies diese Rechnung aus." }] }],
  });
  const data = JSON.parse(textOf(res));

  // Duplikat-Prüfung: gleiches Datum, gleiche Praxis, gleicher Betrag
  let status = "neu";
  if (data.datum && data.betrag_brutto != null) {
    const { data: dups } = await sb.from("invoices").select("id, practice")
      .eq("horse_id", inv.horse_id).eq("invoice_date", data.datum)
      .eq("amount_eur", data.betrag_brutto).neq("id", inv.id);
    if ((dups ?? []).some((d) => !data.praxis || !d.practice || d.practice === data.praxis)) status = "duplikat";
  }
  await sb.from("invoices").update({
    ai_data: data,
    invoice_date: data.datum,
    practice: data.praxis,
    amount_eur: data.betrag_brutto,
    status,
  }).eq("id", inv.id);
  return { data, status };
}

async function horseContext(sb: SupabaseClient, horseId: string) {
  const [horse, health, hoof, weights, sessions, goals, skills] = await Promise.all([
    sb.from("horses").select("name, breed, birth_date, sex, height_cm, weight_kg, notes, hoof_interval_weeks").eq("id", horseId).single(),
    sb.from("health_records").select("id, date, type, practice, vet, reason, diagnosis, treatment, medications, cost_eur, next_date, notes").eq("horse_id", horseId).order("date"),
    sb.from("hoof_care").select("id, date, done_by, farrier_name, measures, finding_vl, finding_vr, finding_hl, finding_hr, cost_eur, next_date, notes").eq("horse_id", horseId).order("date"),
    sb.from("weights").select("date, weight_kg, girth_cm, note").eq("horse_id", horseId).order("date"),
    sb.from("sessions").select("id, kind, started_at, duration_min, mood, note, session_exercises(attempts, successes, rating, exercises(name))").eq("horse_id", horseId).order("started_at", { ascending: false }).limit(150),
    sb.from("goals").select("title, category, start_date, target_date, status").eq("horse_id", horseId),
    sb.from("skill_status").select("status, since, exercises(name)").eq("horse_id", horseId),
  ]);
  if (horse.error) throw new Error("Tier nicht gefunden");
  return JSON.stringify({
    heute: new Date().toISOString().slice(0, 10),
    tier: horse.data,
    gesundheit: health.data,
    hufpflege: hoof.data,
    gewicht: weights.data,
    trainings_und_notizen: sessions.data,
    ziele: goals.data,
    faehigkeiten: skills.data,
  });
}

async function chat(sb: SupabaseClient, horseId: string, question: string) {
  const ctx = await horseContext(sb, horseId);
  const { data: history } = await sb.from("ai_messages").select("role, content")
    .eq("horse_id", horseId).eq("kind", "chat").order("created_at", { ascending: false }).limit(12);
  await sb.from("ai_messages").insert({ horse_id: horseId, kind: "chat", role: "user", content: question });
  const msgs = (history ?? []).reverse().map((m) => ({ role: m.role, content: m.content }));
  msgs.push({ role: "user", content: question });
  const res = await createMessage({
    max_tokens: 16000,
    output_config: { effort: "low" },
    system: [
      {
        type: "text",
        text:
          "Du bist der Assistent der App Hufbuch und beantwortest Fragen zur Gesundheits-, Huf- und Trainingshistorie " +
          "eines Pferdes oder Ponys. Antworte kurz und auf Deutsch, ohne Markdown-Überschriften. Stütze dich nur auf die Daten unten " +
          "und nenne Datum und Art der Einträge, auf die du dich beziehst. Wenn die Daten etwas nicht hergeben, sag das. " +
          DISCLAIMER,
      },
      { type: "text", text: "Daten des Tiers (JSON):\n" + ctx, cache_control: { type: "ephemeral" } },
    ],
    messages: msgs,
  });
  const answer = textOf(res);
  await sb.from("ai_messages").insert({ horse_id: horseId, kind: "chat", role: "assistant", content: answer });
  return { answer };
}

async function analyse(sb: SupabaseClient, horseId: string) {
  const ctx = await horseContext(sb, horseId);
  const res = await createMessage({
    max_tokens: 16000,
    output_config: { effort: "high" },
    system:
      "Du erstellst für die App Hufbuch eine Musteranalyse der Historie eines Pferdes oder Ponys. Schreibe auf Deutsch, knapp, " +
      "mit genau diesen Abschnitten als Zeilen, die mit '## ' beginnen: '## Auffälligkeiten' (Liste mit '- ', jeweils Begründung und " +
      "Belege mit Datum), '## Überfällig oder bald fällig' (Impfungen, Kontrollen, Hufpflege nach dem Intervall des Tiers), " +
      "'## Mit dem Tierarzt besprechen' (Fragenliste). Achte auf wiederkehrende Beschwerden, Häufungen nach Jahreszeit, " +
      "Zusammenhänge mit Gewicht, Training oder Hufpflege-Abständen. Bei Ponys und Shetlandponys besonders auf Hinweise zu " +
      "Hufrehe und Equinem Metabolischem Syndrom achten. Wenn die Daten zu dünn sind, sag das ehrlich. " + DISCLAIMER,
    messages: [{ role: "user", content: "Daten des Tiers (JSON):\n" + ctx + "\n\nBitte erstelle die Musteranalyse." }],
  });
  const answer = textOf(res);
  await sb.from("ai_messages").insert({ horse_id: horseId, kind: "analyse", role: "assistant", content: answer });
  return { answer };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: "Nicht angemeldet" }, 401);

    const body = await req.json();
    switch (body.action) {
      case "scan_invoice":
        return json(await scanInvoice(sb, body.invoice_id));
      case "chat":
        return json(await chat(sb, body.horse_id, String(body.question ?? "").slice(0, 4000)));
      case "analyse":
        return json(await analyse(sb, body.horse_id));
      default:
        return json({ error: "Unbekannte Aktion" }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
