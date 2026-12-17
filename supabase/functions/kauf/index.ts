// Hufbuch – Kauf von Heu, Stroh, Pellets & Co. aus gesprochenem Text auslesen.
// Eigene kleine Funktion, damit die große Funktion "ai" dafür nicht neu ausgerollt werden muss.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const nullable = (type: string) => ({ type: [type, "null"] });

const PURCHASE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["item", "label", "date", "quantity", "unit", "unit_price_eur", "total_eur", "supplier", "notes", "unklar"],
  properties: {
    item: { type: "string", enum: ["heu", "stroh", "pellets", "heulage", "kraftfutter", "sonstiges"] },
    label: { ...nullable("string"), description: "Nur bei item=sonstiges: was gekauft wurde, z. B. Mineralfutter" },
    date: { ...nullable("string"), description: "Kaufdatum YYYY-MM-DD; relative Angaben wie gestern auflösen; null wenn nicht genannt" },
    quantity: nullable("number"),
    unit: { ...nullable("string"), description: "Eine von: Rundballen, Quaderballen, Kleinballen, Ballen, Sack, Palette, Stück, kg" },
    unit_price_eur: { ...nullable("number"), description: "Preis je Einheit in Euro" },
    total_eur: { ...nullable("number"), description: "Gesamtpreis in Euro; aus Menge × Einzelpreis berechnen, wenn nur diese genannt sind" },
    supplier: { ...nullable("string"), description: "Händler oder Landwirt" },
    notes: { ...nullable("string"), description: "Sonstige Details wie Schnitt, Lieferung, Qualität; sonst null" },
    unklar: { ...nullable("string"), description: "Kurzer Hinweis auf Deutsch, falls etwas Wichtiges fehlt oder unklar ist, sonst null" },
  },
};

async function parsePurchase(text: string, todayIso: string, suppliers: string[]) {
  if (!text.trim()) throw new Error("Kein Text erkannt.");
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) throw new Error("ANTHROPIC_API_KEY fehlt. Bitte in Supabase unter Edge Functions > Secrets eintragen.");
  const weekday = new Date(todayIso + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long" });
  // deno-lint-ignore no-explicit-any
  const res: any = await (new Anthropic({ apiKey: key }).beta.messages as any).create({
    model: MODEL,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    max_tokens: 2000,
    output_config: { effort: "low", format: { type: "json_schema", schema: PURCHASE_SCHEMA } },
    system:
      "Du füllst in einer Pferde-App das Formular für einen Kauf von Heu, Stroh, Pellets (Einstreu oder Futter), Heulage, " +
      "Kraftfutter oder Sonstigem aus. Der Text ist per Spracheingabe diktiert und kann Erkennungsfehler enthalten " +
      "(z. B. 'Rum Ballen' = Rundballen). Übernimm nur, was gesagt wurde; nicht Genanntes ist null. " +
      "Zahlwörter in Zahlen umwandeln, Beträge in Euro als Zahl. Wird nur 'Ballen' gesagt, nimm 'Ballen'. " +
      `Heute ist ${weekday}, ${todayIso}.` +
      (suppliers.length ? ` Bisher bekannte Händler (Schreibweise übernehmen, wenn gemeint): ${suppliers.slice(0, 30).join(", ")}.` : ""),
    messages: [{ role: "user", content: text.slice(0, 2000) }],
  });
  if (res.stop_reason === "refusal") throw new Error("Die KI hat die Anfrage abgelehnt.");
  const out = res.content.filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
  return JSON.parse(out);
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
    const today = /^\d{4}-\d{2}-\d{2}$/.test(String(body.today)) ? String(body.today) : new Date().toISOString().slice(0, 10);
    const suppliers = Array.isArray(body.suppliers) ? body.suppliers.map(String) : [];
    return json(await parsePurchase(String(body.text ?? ""), today, suppliers));
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
