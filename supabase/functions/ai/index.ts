// Hufbuch – KI-Funktionen: Rechnungsscan, Chat zur Historie, Musteranalyse, Huf-Check, Haltungs- und Zahn-Check.
// Der Anthropic-API-Key liegt nur hier als Secret ANTHROPIC_API_KEY.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { HUFWISSEN, hufwissenAlsText } from "./hufwissen.ts";
import { ANSPRECHPARTNER, answersAlsText, CHECKS, CheckKind, ruleAmpel as checkRuleAmpel } from "./checks.ts";
import { wissenAlsText } from "./wissen.ts";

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


// ---------- Huf-Check ----------

const HOOF_NAMES: Record<string, string> = { vl: "vorne links", vr: "vorne rechts", hl: "hinten links", hr: "hinten rechts" };
const VIEW_NAMES: Record<string, string> = {
  vorne: "von vorne", seitlich: "seitlich (außen)", sohle: "Sohle (Huf aufgehoben)", ballen: "Ballen (von hinten)", pferd: "ganzes Pferd (Haltung)",
};
const AMPEL_RANK: Record<string, number> = { gruen: 0, gelb: 1, rot: 2 };

const HOOF_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "ampel", "titel", "zusammenfassung", "bildqualitaet", "beobachtungen", "moegliche_ursachen",
    "vergleich", "empfehlung", "ansprechpartner", "bis_dahin", "fuer_den_termin",
  ],
  properties: {
    ampel: { type: "string", enum: ["gruen", "gelb", "rot"] },
    titel: { type: "string", description: "Fazit in höchstens 8 Wörtern" },
    zusammenfassung: { type: "string", description: "2–3 Sätze in einfacher Sprache" },
    bildqualitaet: {
      type: "object",
      additionalProperties: false,
      required: ["ausreichend", "hinweise"],
      properties: { ausreichend: { type: "boolean" }, hinweise: { type: "array", items: { type: "string" } } },
    },
    beobachtungen: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["perspektive", "befund", "auffaellig"],
        properties: { perspektive: { type: "string" }, befund: { type: "string" }, auffaellig: { type: "boolean" } },
      },
    },
    moegliche_ursachen: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "einschaetzung", "begruendung"],
        properties: {
          id: { ...nullable("string"), description: "id aus dem Hufwissen, falls passend" },
          name: { type: "string" },
          einschaetzung: { type: "string", enum: ["unwahrscheinlich", "moeglich", "wahrscheinlich"] },
          begruendung: { type: "string" },
        },
      },
    },
    vergleich: { ...nullable("string"), description: "Veränderung gegenüber dem letzten Check desselben Hufs, sonst null" },
    empfehlung: { type: "string" },
    ansprechpartner: { type: "string", enum: ["keiner", "hufschmied", "tierarzt", "tierarzt_sofort"] },
    bis_dahin: { type: "array", items: { type: "string" }, description: "Was die Besitzerin jetzt selbst tun kann" },
    fuer_den_termin: { type: "array", items: { type: "string" }, description: "Fragen oder Hinweise für Tierarzt/Hufschmied" },
  },
};

type Answers = Record<string, string | boolean | null | undefined>;

/** Mindest-Ampel aus dem Fragebogen. Warnzeichen zählen immer, egal was auf den Fotos zu sehen ist. */
function ruleAmpel(a: Answers): { ampel: "gruen" | "gelb" | "rot"; gruende: string[] } {
  const rot: string[] = [], gelb: string[] = [];
  if (a.lahmheit === "deutlich" || a.lahmheit === "kaum_auftreten") rot.push("deutliche Lahmheit");
  if (a.pulsation === "pochend") rot.push("pochende Pulsation");
  if (a.haltung === "saegebock") rot.push("Sägebockstellung (Hufrehe-Verdacht)");
  if (a.ausfluss === "eiter" || a.ausfluss === "blut") rot.push(a.ausfluss === "eiter" ? "Eiter" : "Blutung");
  if (a.waerme === "heiss") rot.push("heißer Huf");
  if (a.waerme === "warm" && (a.pulsation === "leicht" || a.pulsation === "pochend") && a.mehrere_hufe) rot.push("Wärme und Pulsation an mehreren Hufen (Hufrehe-Verdacht)");
  if (a.lahmheit === "leicht") gelb.push("leichte Lahmheit");
  if (a.waerme === "warm") gelb.push("Huf wärmer als sonst");
  if (a.pulsation === "leicht") gelb.push("Pulsation fühlbar");
  if (a.haltung === "entlastet" || a.haltung === "liegt_viel") gelb.push(a.haltung === "entlastet" ? "Huf wird entlastet" : "liegt auffällig viel");
  if (a.geruch === "faulig") gelb.push("fauliger Geruch");
  if (a.ausfluss === "schwarz") gelb.push("schwarze, schmierige Masse");
  if (rot.length) return { ampel: "rot", gruende: rot };
  if (gelb.length) return { ampel: "gelb", gruende: gelb };
  return { ampel: "gruen", gruende: [] };
}

function answersText(a: Answers) {
  const v = (x: unknown) => (x == null || x === "" ? "keine Angabe" : String(x));
  return [
    `Lahmheit: ${v(a.lahmheit)}`,
    `Wärme am Huf: ${v(a.waerme)}`,
    `Pulsation an der Zehenarterie: ${v(a.pulsation)}`,
    `Haltung/Verhalten: ${v(a.haltung)}`,
    `Mehrere Hufe betroffen: ${a.mehrere_hufe ? "ja" : "nein/unbekannt"}`,
    `Geruch: ${v(a.geruch)}`,
    `Ausfluss/Masse: ${v(a.ausfluss)}`,
    `Hufschutz: ${v(a.schutz)}`,
    `Letzte Hufbearbeitung: ${v(a.letzte_pflege)}`,
    `Boden/Haltung zurzeit: ${v(a.boden)}`,
    `Anlass/Notiz der Besitzerin: ${v(a.notiz)}`,
  ].join("\n");
}

async function photoBlocks(sb: SupabaseClient, checkId: string, label: string) {
  const { data: media } = await sb.from("media").select("path, mime, caption").eq("ref_type", "hoof_check").eq("ref_id", checkId).order("created_at").limit(5);
  // deno-lint-ignore no-explicit-any
  const blocks: any[] = [];
  for (const m of media ?? []) {
    const { data: file } = await sb.storage.from("media").download(m.path);
    if (!file) continue;
    const mime = m.mime || file.type || "image/jpeg";
    if (!mime.startsWith("image/")) continue;
    blocks.push({ type: "text", text: `${label}, Perspektive: ${VIEW_NAMES[m.caption ?? ""] ?? m.caption ?? "unbekannt"}` });
    blocks.push({ type: "image", source: { type: "base64", media_type: mime, data: encodeBase64(new Uint8Array(await file.arrayBuffer())) } });
  }
  return blocks;
}

async function hoofCheck(sb: SupabaseClient, checkId: string) {
  const { data: check, error } = await sb.from("hoof_checks").select("*").eq("id", checkId).single();
  if (error || !check) throw new Error("Huf-Check nicht gefunden");
  const answers: Answers = check.answers ?? {};

  const [horse, hoof, health, prev] = await Promise.all([
    sb.from("horses").select("name, breed, birth_date, sex, height_cm, weight_kg, notes, hoof_interval_weeks").eq("id", check.horse_id).single(),
    sb.from("hoof_care").select("date, done_by, measures, finding_vl, finding_vr, finding_hl, finding_hr, notes").eq("horse_id", check.horse_id).order("date", { ascending: false }).limit(5),
    sb.from("health_records").select("date, type, reason, diagnosis, treatment").eq("horse_id", check.horse_id).order("date", { ascending: false }).limit(10),
    sb.from("hoof_checks").select("id, date, ampel, result").eq("horse_id", check.horse_id).eq("hoof", check.hoof)
      .eq("status", "fertig").lt("created_at", check.created_at).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const current = await photoBlocks(sb, check.id, "AKTUELLES Foto");
  if (!current.length) throw new Error("Bitte mindestens ein Foto hinzufügen.");
  const previous = prev.data ? await photoBlocks(sb, prev.data.id, `FRÜHERES Foto vom ${prev.data.date}`) : [];

  const hoofName = HOOF_NAMES[check.hoof] ?? check.hoof;
  const intro = [
    `Huf: ${hoofName}. Datum: ${check.date}.`,
    `Tier: ${JSON.stringify(horse.data ?? {})}`,
    `Letzte Hufpflege-Einträge: ${JSON.stringify(hoof.data ?? [])}`,
    `Letzte Gesundheits-Einträge: ${JSON.stringify(health.data ?? [])}`,
    `Fragebogen:\n${answersText(answers)}`,
    prev.data
      ? `Letzter Check dieses Hufs am ${prev.data.date}: Ampel ${prev.data.ampel}. Ergebnis damals: ${JSON.stringify({ titel: prev.data.result?.titel, zusammenfassung: prev.data.result?.zusammenfassung, beobachtungen: prev.data.result?.beobachtungen })}`
      : "Es gibt noch keinen früheren Check dieses Hufs.",
  ].join("\n\n");

  const res = await createMessage({
    max_tokens: 16000,
    output_config: { effort: "high", format: { type: "json_schema", schema: HOOF_SCHEMA } },
    system: [
      {
        type: "text",
        text:
          "Du bist die Huf-Check-Funktion der App Hufbuch. Eine Pferdebesitzerin (kein Fachpublikum) schickt Fotos eines Hufs ihres Pferdes " +
          "oder Ponys und einen kurzen Fragebogen. Du beschreibst sachlich, was auf den Fotos zu sehen ist, nennst mögliche Ursachen aus dem " +
          "Hufwissen unten und gibst eine Ampel:\n" +
          "- gruen: nichts Auffälliges, normale Pflege reicht.\n" +
          "- gelb: Auffälligkeit, die der Hufschmied/Hufpfleger beim nächsten Termin ansehen sollte oder die beobachtet werden muss; bei Zweifel Tierarzt in den nächsten Tagen.\n" +
          "- rot: Warnzeichen, Tierarzt heute anrufen (tierarzt_sofort bei Hufrehe-Verdacht, Nageltritt, starker Lahmheit, Eiter, Blutung).\n" +
          "Regeln: Du stellst keine Diagnose, sondern nennst Möglichkeiten mit Einschätzung. Schreibe auf Deutsch, in einfacher Sprache, du-Form. " +
          "Beschreibe nur, was wirklich zu sehen ist; wenn ein Bereich nicht sichtbar ist oder die Bildqualität (Schmutz, Unschärfe, Schatten, " +
          "Winkel) nicht reicht, sag das in bildqualitaet und rate nicht. Viele Probleme (frühe Hufrehe, Hufrollensyndrom, Abszess in der Tiefe) " +
          "sind auf Fotos nicht sicher zu erkennen; dann zählen die Angaben im Fragebogen. Warnzeichen aus dem Fragebogen haben immer Vorrang " +
          "vor einem unauffälligen Foto. Wenn frühere Fotos desselben Hufs mitgeschickt werden, vergleiche gezielt (Hornringe, Zehenlänge, " +
          "Winkel, Strahl, weiße Linie, Spalten) und beschreibe Veränderungen in 'vergleich'; achte darauf, ob die Perspektiven vergleichbar sind. " +
          "Bei Ponys und Shetlandponys besonders auf Hinweise auf Hufrehe achten (divergierende Ringe, verbreiterte weiße Linie an der Zehe). " +
          "Wenn auf einem Foto kein Huf zu sehen ist, Ampel nach Fragebogen setzen und in bildqualitaet erklären. " + DISCLAIMER,
      },
      { type: "text", text: "Hufwissen (Nachschlageteil der App):\n\n" + hufwissenAlsText(), cache_control: { type: "ephemeral" } },
    ],
    messages: [{
      role: "user",
      content: [
        { type: "text", text: intro },
        ...current,
        ...previous,
        { type: "text", text: "Bitte führe den Huf-Check durch." },
      ],
    }],
  });

  // deno-lint-ignore no-explicit-any
  const result: any = JSON.parse(textOf(res));
  const rule = ruleAmpel(answers);
  result.ampel_ki = result.ampel;
  if (AMPEL_RANK[rule.ampel] > AMPEL_RANK[result.ampel]) {
    result.ampel = rule.ampel;
    result.regel_hinweis = `Ampel wegen deiner Angaben auf ${rule.ampel === "rot" ? "Rot" : "Gelb"} gesetzt: ${rule.gruende.join(", ")}.`;
  }
  if (result.ampel === "rot" && !String(result.ansprechpartner).startsWith("tierarzt")) result.ansprechpartner = "tierarzt";
  const ids = new Set(HUFWISSEN.map((e) => e.id));
  for (const u of result.moegliche_ursachen ?? []) if (u.id && !ids.has(u.id)) u.id = null;
  result.vergleich_mit = prev.data ? { id: prev.data.id, date: prev.data.date } : null;

  await sb.from("hoof_checks").update({ result, ampel: result.ampel, status: "fertig" }).eq("id", check.id);
  return { result };
}

// ---------- Haltungs- und Zahn-Check ----------

const BODY_SCHEMA = {
  ...HOOF_SCHEMA,
  required: [...HOOF_SCHEMA.required, "kennzahlen"],
  properties: {
    ...HOOF_SCHEMA.properties,
    ansprechpartner: { type: "string", enum: Object.keys(ANSPRECHPARTNER) },
    kennzahlen: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "wert", "erklaerung"],
        properties: { name: { type: "string" }, wert: { type: "string" }, erklaerung: { type: "string" } },
      },
    },
  },
};

async function bodyPhotoBlocks(sb: SupabaseClient, checkId: string, label: string, views: Record<string, string>) {
  const { data: media } = await sb.from("media").select("path, mime, caption").eq("ref_type", "body_check").eq("ref_id", checkId).order("created_at").limit(6);
  // deno-lint-ignore no-explicit-any
  const blocks: any[] = [];
  for (const m of media ?? []) {
    const { data: file } = await sb.storage.from("media").download(m.path);
    if (!file) continue;
    const mime = m.mime || file.type || "image/jpeg";
    if (!mime.startsWith("image/")) continue;
    blocks.push({ type: "text", text: `${label}, Perspektive: ${views[m.caption ?? ""] ?? m.caption ?? "unbekannt"}` });
    blocks.push({ type: "image", source: { type: "base64", media_type: mime, data: encodeBase64(new Uint8Array(await file.arrayBuffer())) } });
  }
  return blocks;
}

async function bodyCheck(sb: SupabaseClient, checkId: string) {
  const { data: check, error } = await sb.from("body_checks").select("*").eq("id", checkId).single();
  if (error || !check) throw new Error("Check nicht gefunden");
  const def = CHECKS[check.kind as CheckKind];
  if (!def) throw new Error("Unbekannte Check-Art");
  const answers = check.answers ?? {};
  const views = Object.fromEntries(def.views.map((v) => [v.id, v.title]));

  const [horse, health, weights, prev] = await Promise.all([
    sb.from("horses").select("name, breed, birth_date, sex, height_cm, weight_kg, notes").eq("id", check.horse_id).single(),
    sb.from("health_records").select("date, type, reason, diagnosis, treatment").eq("horse_id", check.horse_id).order("date", { ascending: false }).limit(15),
    sb.from("weights").select("date, weight_kg, girth_cm, note").eq("horse_id", check.horse_id).order("date", { ascending: false }).limit(12),
    sb.from("body_checks").select("id, date, ampel, result").eq("horse_id", check.horse_id).eq("kind", check.kind)
      .eq("status", "fertig").lt("created_at", check.created_at).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const current = await bodyPhotoBlocks(sb, check.id, "AKTUELLES Foto", views);
  if (!current.length) throw new Error("Bitte mindestens ein Foto hinzufügen.");
  const previous = prev.data ? await bodyPhotoBlocks(sb, prev.data.id, `FRÜHERES Foto vom ${prev.data.date}`, views) : [];

  const intro = [
    `Check: ${def.title}. Datum: ${check.date}.`,
    `Tier: ${JSON.stringify(horse.data ?? {})}`,
    `Gesundheits-Einträge (neueste zuerst): ${JSON.stringify(health.data ?? [])}`,
    `Gewicht/Bauchumfang (neueste zuerst): ${JSON.stringify(weights.data ?? [])}`,
    `Fragebogen:\n${answersAlsText(def, answers)}`,
    prev.data
      ? `Letzter ${def.title} am ${prev.data.date}: Ampel ${prev.data.ampel}. Ergebnis damals: ${JSON.stringify({ titel: prev.data.result?.titel, zusammenfassung: prev.data.result?.zusammenfassung, beobachtungen: prev.data.result?.beobachtungen, kennzahlen: prev.data.result?.kennzahlen })}`
      : `Es gibt noch keinen früheren ${def.title}.`,
  ].join("\n\n");

  const res = await createMessage({
    max_tokens: 16000,
    output_config: { effort: "high", format: { type: "json_schema", schema: BODY_SCHEMA } },
    system: [
      {
        type: "text",
        text:
          `Du bist die Funktion "${def.title}" der App Hufbuch. Eine Pferdebesitzerin (kein Fachpublikum) schickt Fotos ihres Pferdes oder Ponys ` +
          "und einen kurzen Fragebogen. Du beschreibst sachlich, was auf den Fotos zu sehen ist, nennst mögliche Ursachen aus dem Wissen unten " +
          "(id angeben, wenn passend) und gibst eine Ampel:\n" +
          "- gruen: nichts Auffälliges.\n" +
          "- gelb: Auffälligkeit, die beobachtet oder beim nächsten Termin (Tierarzt, Pferdezahnarzt, Trainer, Hufschmied) besprochen werden sollte.\n" +
          "- rot: Warnzeichen, Tierarzt heute anrufen (tierarzt_sofort bei Notfällen wie Hufrehe-Verdacht, Kolik, Futterverweigerung, Schlundverstopfung).\n" +
          def.focus + " " + def.kennzahlen + "\n" +
          "Regeln: Du stellst keine Diagnose, sondern nennst Möglichkeiten mit Einschätzung. Schreibe auf Deutsch, in einfacher Sprache, du-Form. " +
          "Beschreibe nur, was wirklich zu sehen ist; wenn etwas nicht sichtbar ist oder die Bildqualität nicht reicht, sag das in bildqualitaet und rate nicht. " +
          "Warnzeichen aus dem Fragebogen haben immer Vorrang vor unauffälligen Fotos. Wenn frühere Fotos mitgeschickt werden, vergleiche gezielt und " +
          "beschreibe Veränderungen in 'vergleich'; achte darauf, ob die Perspektiven vergleichbar sind. Wenn auf einem Foto nicht das Erwartete zu sehen ist, " +
          "sag das in bildqualitaet. " + DISCLAIMER,
      },
      { type: "text", text: `Wissen (Nachschlageteil der App):\n\n${wissenAlsText(def.wissen)}`, cache_control: { type: "ephemeral" } },
    ],
    messages: [{
      role: "user",
      content: [{ type: "text", text: intro }, ...current, ...previous, { type: "text", text: `Bitte führe den ${def.title} durch.` }],
    }],
  });

  // deno-lint-ignore no-explicit-any
  const result: any = JSON.parse(textOf(res));
  const rule = checkRuleAmpel(def, answers, new Date(check.date + "T12:00:00"));
  result.ampel_ki = result.ampel;
  if (AMPEL_RANK[rule.ampel] > AMPEL_RANK[result.ampel]) {
    result.ampel = rule.ampel;
    result.regel_hinweis = `Ampel wegen deiner Angaben auf ${rule.ampel === "rot" ? "Rot" : "Gelb"} gesetzt: ${rule.gruende.join(", ")}.`;
  }
  if (result.ampel === "rot" && !String(result.ansprechpartner).startsWith("tierarzt")) result.ansprechpartner = "tierarzt";
  const ids = new Set(def.wissen.eintraege.map((e) => e.id));
  for (const u of result.moegliche_ursachen ?? []) if (u.id && !ids.has(u.id)) u.id = null;
  result.vergleich_mit = prev.data ? { id: prev.data.id, date: prev.data.date } : null;

  await sb.from("body_checks").update({ result, ampel: result.ampel, status: "fertig" }).eq("id", check.id);
  return { result };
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
      case "hoof_check":
        return json(await hoofCheck(sb, body.check_id));
      case "body_check":
        return json(await bodyCheck(sb, body.check_id));
      default:
        return json({ error: "Unbekannte Aktion" }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
