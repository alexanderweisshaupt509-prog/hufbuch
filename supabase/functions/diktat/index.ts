// Hufbuch – Diktat auf der Startseite: Aus frei gesprochenem Text erkennt Claude, um welche Einträge es geht
// (Training, Tagebuch-Notiz, Tierarzt, Hufpflege, Kauf, Gewicht) und füllt die passenden Felder aus.
// Nicht Genanntes bleibt null. Eigene kleine Funktion, damit die große Funktion "ai" nicht neu ausgerollt werden muss.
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
const n = (type: string, description?: string) => ({ type: [type, "null"], ...(description ? { description } : {}) });
/** Auswahl aus festen Werten oder null. */
const oneOrNull = (values: string[], description: string) => ({ anyOf: [{ type: "string", enum: values }, { type: "null" }], description });

const HOOF_MEASURES = ["Ausschneiden", "Raspeln", "Beschlag", "Hufschuhe", "Strahlpflege", "Hufrehe-Kontrolle", "Hufgeschwür", "Röntgen"];

// Flache Struktur: Jeder Eintrag hat alle Felder, nur die zur Art passenden werden gefüllt, der Rest ist null.
const ENTRY = {
  type: "object",
  additionalProperties: false,
  required: [
    "art", "tier", "datum", "notiz",
    "dauer_min", "stimmung",
    "tierarzt_art", "praxis", "tierarzt", "anlass", "diagnose", "massnahmen", "medikamente", "naechster_termin",
    "huf_durch", "huf_name", "huf_massnahmen", "befund_vl", "befund_vr", "befund_hl", "befund_hr",
    "kauf_artikel", "kauf_bezeichnung", "menge", "einheit", "einzelpreis_eur", "haendler",
    "kosten_eur", "gewicht_kg", "bauchumfang_cm",
  ],
  properties: {
    art: { type: "string", enum: ["training", "notiz", "tierarzt", "hufpflege", "kauf", "gewicht"] },
    tier: n("string", "Name des Tiers, wenn genannt (Schreibweise aus der Liste der Tiere übernehmen), sonst null"),
    datum: n("string", "YYYY-MM-DD; relative Angaben wie gestern, vorgestern, letzten Montag auflösen; null wenn nicht genannt"),
    notiz: n("string", "Alles Weitere zu diesem Eintrag, das in kein anderes Feld passt, knapp in ganzen Sätzen; bei art=notiz der eigentliche Tagebuchtext"),
    // Training
    dauer_min: n("integer", "Nur training: Dauer in Minuten"),
    stimmung: n("integer", "Nur training: Laune/Mitarbeit 1 (schlecht) bis 5 (super), nur wenn klar ausgedrückt"),
    // Tierarzt
    tierarzt_art: oneOrNull(["tierarzt", "impfung", "wurmkur", "zahn", "krankheit", "sonstiges"], "Nur tierarzt"),
    praxis: n("string", "Nur tierarzt: Name der Praxis/Klinik"),
    tierarzt: n("string", "Nur tierarzt: Name der Tierärztin/des Tierarztes"),
    anlass: n("string", "Nur tierarzt: kurz, z. B. Routine, Impfung, Zahnkontrolle, Lahmheit, Kolik, Verletzung, Husten"),
    diagnose: n("string", "Nur tierarzt: Befund/Diagnose"),
    massnahmen: n("string", "Nur tierarzt: was gemacht wurde"),
    medikamente: {
      type: "array",
      description: "Nur tierarzt: genannte Medikamente, sonst leere Liste",
      items: {
        type: "object", additionalProperties: false, required: ["name", "dosis", "dauer"],
        properties: { name: { type: "string" }, dosis: n("string"), dauer: n("string") },
      },
    },
    naechster_termin: n("string", "tierarzt oder hufpflege: nächster Termin/Kontrolle YYYY-MM-DD, nur wenn genannt"),
    // Hufpflege
    huf_durch: oneOrNull(["schmied", "hufpfleger", "selbst"], "Nur hufpflege: wer"),
    huf_name: n("string", "Nur hufpflege: Name des Schmieds/Hufpflegers"),
    huf_massnahmen: { type: "array", items: { type: "string", enum: HOOF_MEASURES }, description: "Nur hufpflege: genannte Maßnahmen, sonst leere Liste" },
    befund_vl: n("string", "Nur hufpflege: Befund vorne links"),
    befund_vr: n("string", "Nur hufpflege: Befund vorne rechts"),
    befund_hl: n("string", "Nur hufpflege: Befund hinten links"),
    befund_hr: n("string", "Nur hufpflege: Befund hinten rechts"),
    // Kauf
    kauf_artikel: oneOrNull(["heu", "stroh", "pellets", "heulage", "kraftfutter", "sonstiges"], "Nur kauf"),
    kauf_bezeichnung: n("string", "Nur kauf mit kauf_artikel=sonstiges: was gekauft wurde, z. B. Mineralfutter, Halfter"),
    menge: n("number", "Nur kauf"),
    einheit: n("string", "Nur kauf: eine von Rundballen, Quaderballen, Kleinballen, Ballen, Sack, Palette, Stück, kg"),
    einzelpreis_eur: n("number", "Nur kauf: Preis je Einheit"),
    haendler: n("string", "Nur kauf: Händler oder Landwirt"),
    // Gemeinsam
    kosten_eur: n("number", "tierarzt, hufpflege oder kauf: Gesamtbetrag in Euro; bei kauf aus Menge × Einzelpreis berechnen, wenn nur diese genannt sind"),
    gewicht_kg: n("number", "Nur gewicht"),
    bauchumfang_cm: n("number", "Nur gewicht: Bauch-/Gurtumfang"),
  },
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["eintraege", "unklar"],
  properties: {
    eintraege: { type: "array", items: ENTRY },
    unklar: n("string", "Kurzer Hinweis auf Deutsch, falls etwas Wichtiges fehlt oder unklar ist, sonst null"),
  },
};

type Ctx = { today: string; horses: string[]; current: string | null; suppliers: string[]; people: string[] };

async function parse(text: string, c: Ctx) {
  if (!text.trim()) throw new Error("Kein Text erkannt.");
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) throw new Error("ANTHROPIC_API_KEY fehlt. Bitte in Supabase unter Edge Functions > Secrets eintragen.");
  const weekday = new Date(c.today + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long" });
  const system = [
    "Du hilfst in einer Pferde-App (Hufbuch) beim Eintragen. Der Text ist per Spracheingabe diktiert und kann Erkennungsfehler enthalten " +
      "(z. B. 'Rum Ballen' = Rundballen, 'Huf Schmied' = Hufschmied). Erkenne, welche Einträge gemeint sind, und fülle die Felder aus.",
    "Eintragsarten: training = Trainingseinheit/Reiten/Bodenarbeit/Longieren; notiz = allgemeiner Tagebucheintrag (Beobachtung, Ausflug, Weide, Stimmung); " +
      "tierarzt = Tierarztbesuch, Impfung, Wurmkur, Zahnbehandlung, Krankheit oder Verletzung; hufpflege = Hufschmied, Hufpfleger oder selbst Hufe gemacht; " +
      "kauf = etwas gekauft (Heu, Stroh, Pellets, Futter, Zubehör); gewicht = Gewicht oder Bauchumfang gemessen.",
    "Wichtig: Übernimm nur, was gesagt wurde. Erfinde nichts und rate keine Werte. Nicht Genanntes ist null bzw. eine leere Liste. " +
      "Felder, die nicht zur Art des Eintrags gehören, sind immer null bzw. leer.",
    "Mehrere Einträge nur, wenn wirklich verschiedene Dinge berichtet werden (z. B. Hufschmied war da UND Pellets gekauft). " +
      "Gehört alles zu einem Ereignis, ist es ein Eintrag. Eine Wurmkur, die man selbst gegeben hat, ist tierarzt mit tierarzt_art=wurmkur.",
    "Zahlwörter in Zahlen umwandeln, Beträge als Zahl in Euro. Datum immer als YYYY-MM-DD. " +
      `Heute ist ${weekday}, ${c.today}. Wird kein Tag genannt, ist datum null (die App nimmt dann heute).`,
    c.horses.length
      ? `Tiere in der App: ${c.horses.join(", ")}.${c.current ? ` Gerade ausgewählt: ${c.current}.` : ""} Feld tier nur füllen, wenn ein Tier genannt wird.`
      : "",
    c.people.length ? `Bekannte Tierärzte, Praxen, Hufschmiede (Schreibweise übernehmen, wenn gemeint): ${c.people.slice(0, 30).join(", ")}.` : "",
    c.suppliers.length ? `Bekannte Händler (Schreibweise übernehmen, wenn gemeint): ${c.suppliers.slice(0, 30).join(", ")}.` : "",
  ].filter(Boolean).join("\n");

  // deno-lint-ignore no-explicit-any
  const res: any = await (new Anthropic({ apiKey: key }).beta.messages as any).create({
    model: MODEL,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    max_tokens: 4000,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system,
    messages: [{ role: "user", content: text.slice(0, 4000) }],
  });
  if (res.stop_reason === "refusal") throw new Error("Die KI hat die Anfrage abgelehnt.");
  const out = res.content.filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
  return JSON.parse(out);
}

const strings = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);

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
    return json(await parse(String(body.text ?? ""), {
      today,
      horses: strings(body.horses),
      current: body.current ? String(body.current) : null,
      suppliers: strings(body.suppliers),
      people: strings(body.people),
    }));
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
