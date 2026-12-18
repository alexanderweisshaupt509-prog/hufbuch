// Diktat auf der Startseite: frei erzählen, Claude erkennt die Art des Eintrags (Training, Notiz, Tierarzt,
// Hufpflege, Kauf, Gewicht) und füllt die Felder vor. Nichts wird gespeichert, bevor man es geprüft hat.
import { useState } from "react";
import { addDays, ai, FeedPurchase, Horse, isNetworkError, sb, today } from "../lib/supabase";
import { Op, saveEntry } from "../lib/offline";
import { Busy, ErrorBox, Field, Sheet } from "../components/ui";
import { DictationInput, useSpeech } from "../components/Dictation";
import { HEALTH_TYPES, HOOF_MEASURES, REASONS } from "./Health";
import { ITEM_KEYS, ITEMS } from "./Expenses";

export type Art = "training" | "notiz" | "tierarzt" | "hufpflege" | "kauf" | "gewicht";
export const ARTS: Record<Art, { label: string; icon: string }> = {
  training: { label: "Training", icon: "🏇" },
  notiz: { label: "Tagebuch-Notiz", icon: "📝" },
  tierarzt: { label: "Tierarzt / Gesundheit", icon: "🩺" },
  hufpflege: { label: "Hufpflege", icon: "🔨" },
  kauf: { label: "Kauf / Ausgabe", icon: "🛒" },
  gewicht: { label: "Gewicht", icon: "⚖️" },
};
const ART_KEYS = Object.keys(ARTS) as Art[];

/** Antwort der Funktion "diktat" (ein Eintrag, nicht Genanntes ist null). */
export type AiEntry = {
  art: Art; tier: string | null; datum: string | null; notiz: string | null;
  dauer_min: number | null; stimmung: number | null;
  tierarzt_art: string | null; praxis: string | null; tierarzt: string | null; anlass: string | null; diagnose: string | null;
  massnahmen: string | null; medikamente: { name: string; dosis: string | null; dauer: string | null }[]; naechster_termin: string | null;
  huf_durch: string | null; huf_name: string | null; huf_massnahmen: string[];
  befund_vl: string | null; befund_vr: string | null; befund_hl: string | null; befund_hr: string | null;
  kauf_artikel: FeedPurchase["item"] | null; kauf_bezeichnung: string | null; menge: number | null; einheit: string | null;
  einzelpreis_eur: number | null; haendler: string | null; kosten_eur: number | null; gewicht_kg: number | null; bauchumfang_cm: number | null;
};
type AiResult = { eintraege: AiEntry[]; unklar: string | null };

type Fields = {
  date: string; note: string; duration: string; mood: number | null;
  health_type: string; practice: string; vet: string; reason: string; diagnosis: string; treatment: string; meds: string; next_date: string;
  done_by: string; farrier_name: string; vl: string; vr: string; hl: string; hr: string;
  item: FeedPurchase["item"]; label: string; quantity: string; unit: string; unit_price: string; cost: string;
  weight: string; girth: string;
};
export type Draft = { key: string; include: boolean; art: Art; horseId: string; f: Fields; measures: string[] };

const s = (v: string | null | undefined) => v ?? "";
const numStr = (n: number | null | undefined) => (n == null ? "" : Number(n).toLocaleString("de-DE", { maximumFractionDigits: 2, useGrouping: false }));
const eurStr = (n: number | null | undefined) => (n == null ? "" : Number(n).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }));
const num = (v: string) => (v.trim() === "" ? null : Number(v.trim().replace(",", ".")));
const isDate = (v: string | null | undefined) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** KI-Ergebnis in Formularwerte umwandeln. Fehlende Angaben bleiben leer. */
export function toDraft(e: AiEntry, horses: Horse[], current: Horse): Draft {
  const named = e.tier ? horses.find((h) => h.name.trim().toLowerCase() === e.tier!.trim().toLowerCase()) : undefined;
  const item = e.kauf_artikel && ITEMS[e.kauf_artikel] ? e.kauf_artikel : "sonstiges";
  const unit = e.einheit ?? ITEMS[item].units[0];
  return {
    key: crypto.randomUUID(),
    include: true,
    art: ARTS[e.art] ? e.art : "notiz",
    // Käufe gelten ohne Nennung eines Tiers für den ganzen Stall, alles andere für das ausgewählte Tier.
    horseId: named?.id ?? (e.art === "kauf" ? "" : current.id),
    measures: (e.huf_massnahmen ?? []).filter((m) => HOOF_MEASURES.includes(m)),
    f: {
      date: isDate(e.datum) ? e.datum! : today(),
      note: s(e.notiz),
      duration: e.dauer_min == null ? "" : String(e.dauer_min),
      mood: e.stimmung && e.stimmung >= 1 && e.stimmung <= 5 ? Math.round(e.stimmung) : null,
      health_type: e.tierarzt_art && HEALTH_TYPES[e.tierarzt_art] ? e.tierarzt_art : "tierarzt",
      practice: s(e.praxis), vet: s(e.tierarzt), reason: s(e.anlass), diagnosis: s(e.diagnose), treatment: s(e.massnahmen),
      meds: (e.medikamente ?? []).map((m) => [m.name, m.dosis, m.dauer].filter(Boolean).join(" – ")).join("\n"),
      next_date: isDate(e.naechster_termin) ? e.naechster_termin! : "",
      done_by: e.huf_durch ?? "schmied", farrier_name: s(e.huf_name),
      vl: s(e.befund_vl), vr: s(e.befund_vr), hl: s(e.befund_hl), hr: s(e.befund_hr),
      item, label: s(e.kauf_bezeichnung), quantity: numStr(e.menge), unit,
      unit_price: eurStr(e.einzelpreis_eur), cost: eurStr(e.kosten_eur),
      weight: numStr(e.gewicht_kg), girth: numStr(e.bauchumfang_cm),
    },
  };
}

function textToMeds(t: string) {
  return t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [name, dosis, dauer] = l.split(/\s+[–-]\s+/);
    return { name, dosis: dosis ?? null, dauer: dauer ?? null };
  });
}

/** Prüft einen Entwurf. Gibt eine Fehlermeldung zurück oder null. */
export function problem(d: Draft): string | null {
  const f = d.f;
  if (!isDate(f.date)) return "Bitte ein Datum angeben.";
  const bad = (v: string) => v.trim() !== "" && isNaN(num(v)!);
  if ([f.duration, f.quantity, f.unit_price, f.cost, f.weight, f.girth].some(bad)) return "Eine Zahl ist nicht lesbar (bitte nur Ziffern, Komma erlaubt).";
  if (d.art === "notiz" && !f.note.trim()) return "Die Notiz ist leer.";
  if (d.art === "kauf" && num(f.cost) == null) return "Für einen Kauf wird ein Preis gebraucht (Gesamtpreis oder Menge und Einzelpreis).";
  if (d.art === "gewicht" && num(f.weight) == null && num(f.girth) == null) return "Bitte Gewicht oder Bauchumfang angeben.";
  if (d.art !== "kauf" && !d.horseId) return "Bitte ein Tier auswählen.";
  return null;
}

/** Speichervorgänge für einen Entwurf, im selben Format wie die einzelnen Formulare der App. */
export function toJob(d: Draft, horses: Horse[]): { label: string; horseId: string | null; ops: Op[]; preview?: { date: string; text: string | null } } {
  const f = d.f, id = crypto.randomUUID(), horse = horses.find((h) => h.id === d.horseId);
  const hid = d.horseId || null;
  const at = f.date === today() ? new Date().toISOString() : new Date(f.date + "T12:00:00").toISOString();
  const nul = (v: string) => v.trim() || null;
  switch (d.art) {
    case "training": {
      const dur = num(f.duration);
      return {
        label: `Training · ${dur ?? 0} Min.`, horseId: hid, preview: { date: at, text: nul(f.note) },
        ops: [{ table: "sessions", op: "insert", row: { id, horse_id: hid, kind: "training", started_at: at, duration_min: dur == null ? 0 : Math.round(dur), mood: f.mood, note: nul(f.note) } }],
      };
    }
    case "notiz":
      return {
        label: "Notiz", horseId: hid, preview: { date: at, text: nul(f.note) },
        ops: [{ table: "sessions", op: "insert", row: { id, horse_id: hid, kind: "notiz", started_at: at, duration_min: 0, note: nul(f.note), mood: null } }],
      };
    case "tierarzt":
      return {
        label: `Tierarzt · ${HEALTH_TYPES[f.health_type] ?? f.health_type}`, horseId: hid,
        ops: [{ table: "health_records", op: "insert", row: {
          id, horse_id: hid, date: f.date, type: f.health_type, practice: nul(f.practice), vet: nul(f.vet), reason: nul(f.reason),
          diagnosis: nul(f.diagnosis), treatment: nul(f.treatment), medications: textToMeds(f.meds),
          cost_eur: num(f.cost), next_date: f.next_date || null, notes: nul(f.note),
        } }],
      };
    case "hufpflege": {
      const self = f.done_by === "selbst";
      return {
        label: "Hufpflege", horseId: hid, preview: { date: f.date + "T12:00:00", text: d.measures.join(", ") || null },
        ops: [{ table: "hoof_care", op: "insert", row: {
          id, horse_id: hid, date: f.date, done_by: f.done_by, farrier_name: self ? null : nul(f.farrier_name), measures: d.measures,
          finding_vl: nul(f.vl), finding_vr: nul(f.vr), finding_hl: nul(f.hl), finding_hr: nul(f.hr),
          cost_eur: self ? null : num(f.cost),
          next_date: f.next_date || addDays(f.date, (horse?.hoof_interval_weeks ?? 6) * 7), notes: nul(f.note),
        } }],
      };
    }
    case "kauf": {
      const quantity = num(f.quantity);
      return {
        label: `Kauf · ${ITEMS[f.item].label}`, horseId: hid,
        ops: [{ table: "feed_purchases", op: "insert", row: {
          id, date: f.date, item: f.item, label: f.item === "sonstiges" ? nul(f.label) : null,
          quantity, unit: quantity != null ? f.unit : null, unit_price_eur: num(f.unit_price), total_eur: num(f.cost),
          supplier: nul(f.practice), horse_id: hid, notes: nul(f.note), receipt_path: null,
        } }],
      };
    }
    case "gewicht": {
      const w = num(f.weight);
      return {
        label: "Gewicht", horseId: hid,
        ops: [
          { table: "weights", op: "insert", row: { id, horse_id: hid, date: f.date, weight_kg: w, girth_cm: num(f.girth), note: nul(f.note) } },
          ...(w != null ? [{ table: "horses", op: "update" as const, row: { id: hid, weight_kg: w } }] : []),
        ],
      };
    }
  }
}

/** Händler beim Kauf landen im Feld "practice" des Entwurfs, damit das Feld beim Wechsel der Art erhalten bleibt. */
function withSupplier(d: Draft, e: AiEntry): Draft {
  return e.art === "kauf" ? { ...d, f: { ...d.f, practice: s(e.haendler) } } : d;
}

export default function DictateEntry({ horse, horses, onClose, onDone }: { horse: Horse; horses: Horse[]; onClose: () => void; onDone: (msg: string) => void }) {
  const sp = useSpeech();
  const [busy, setBusy] = useState<null | "lesen" | "speichern">(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [unklar, setUnklar] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [offline, setOffline] = useState(!navigator.onLine);

  async function analyse() {
    sp.stop();
    setBusy("lesen"); setErr(null);
    try {
      if (!navigator.onLine) { setOffline(true); return; }
      const [feed, health, hoof] = await Promise.all([
        sb.from("feed_purchases").select("supplier").not("supplier", "is", null).order("date", { ascending: false }).limit(100),
        sb.from("health_records").select("practice, vet").order("date", { ascending: false }).limit(50),
        sb.from("hoof_care").select("farrier_name").not("farrier_name", "is", null).order("date", { ascending: false }).limit(30),
      ]);
      const uniq = (l: (string | null | undefined)[]) => [...new Set(l.filter(Boolean) as string[])];
      const r = await ai<AiResult>({
        text: sp.text, today: today(), horses: horses.map((h) => h.name), current: horse.name,
        suppliers: uniq((feed.data ?? []).map((x: { supplier: string | null }) => x.supplier)),
        people: uniq([
          ...(health.data ?? []).flatMap((x: { practice: string | null; vet: string | null }) => [x.practice, x.vet]),
          ...(hoof.data ?? []).map((x: { farrier_name: string | null }) => x.farrier_name),
        ]),
      }, "diktat");
      const list = (r.eintraege ?? []).map((e) => withSupplier(toDraft(e, horses, horse), e));
      if (!list.length) { setErr("Claude hat darin keinen Eintrag erkannt. Erzähl etwas ausführlicher, was passiert ist."); return; }
      setDrafts(list); setUnklar(r.unklar);
    } catch (e) {
      if (isNetworkError(e)) setOffline(true);
      else setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(null); }
  }

  /** Ohne Netz: Text als Tagebuch-Notiz behalten, damit nichts verloren geht. */
  function asNote() {
    setDrafts([{ ...toDraft({ art: "notiz", notiz: sp.text.trim() } as AiEntry, horses, horse), key: crypto.randomUUID() }]);
    setUnklar(null);
  }

  async function saveAll() {
    if (!drafts) return;
    const chosen = drafts.filter((d) => d.include);
    const bad = chosen.map((d) => [d, problem(d)] as const).find(([, p]) => p);
    if (bad) { setErr(`${ARTS[bad[0].art].label}: ${bad[1]}`); return; }
    setBusy("speichern"); setErr(null);
    let waiting = 0, saved = 0;
    try {
      for (const d of chosen) {
        const res = await saveEntry({ ...toJob(d, horses), photos: [] });
        if (res.status === "wartet") waiting++;
        saved++;
        setDrafts((l) => l && l.filter((x) => x.key !== d.key));
      }
      const what = saved === 1 ? "1 Eintrag" : `${saved} Einträge`;
      onDone(waiting ? `${what} auf dem iPhone gespeichert. Wird übertragen, sobald wieder Netz da ist.` : `${what} gespeichert.`);
      onClose();
    } catch (e) {
      setErr(`${saved ? `${saved} gespeichert, dann Fehler: ` : ""}${e instanceof Error ? e.message : String(e)}`);
    } finally { setBusy(null); }
  }

  const upd = (key: string, patch: Partial<Draft>) => setDrafts((l) => l && l.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const count = drafts?.filter((d) => d.include).length ?? 0;

  if (drafts) {
    return (
      <Sheet title="Prüfen und speichern" onClose={onClose} footer={
        <button className="btn" disabled={!!busy || count === 0} onClick={saveAll}>
          {busy === "speichern" ? "Speichert …" : count === 1 ? "Eintrag speichern" : `${count} Einträge speichern`}
        </button>
      }>
        <div className="note small">
          ✨ {drafts.length === 1 ? "Erkannt aus" : `${drafts.length} Einträge erkannt aus`}: „{sp.text.trim()}“. Leere Felder wurden nicht genannt. Bitte kurz prüfen.
          {unklar && <><br /><strong>Hinweis:</strong> {unklar}</>}
        </div>
        {drafts.map((d) => (
          <DraftCard key={d.key} d={d} horses={horses} onChange={(p) => upd(d.key, p)} />
        ))}
        <button className="link" onClick={() => setDrafts(null)}>← Text ändern und neu auswerten</button>
        <ErrorBox error={err} />
      </Sheet>
    );
  }

  return (
    <Sheet title="Eintrag diktieren" onClose={onClose} footer={
      offline
        ? <button className="btn" disabled={!sp.text.trim()} onClick={asNote}>Als Tagebuch-Notiz speichern</button>
        : <button className="btn" disabled={!!busy || !sp.text.trim()} onClick={analyse}>{busy ? "Claude liest aus …" : "✨ Auswerten"}</button>
    }>
      <p className="muted small">
        Erzähl einfach, was war, zum Beispiel: „Heute war der Hufschmied Becker da, vorne neu beschlagen, 95 Euro.“ oder
        „Gestern 40 Minuten longiert, Mia war super drauf. Außerdem 10 Sack Pellets bei Raiffeisen für 8,90 das Stück gekauft.“
        Claude erkennt, was für ein Eintrag es ist, und füllt die Felder vor. Du prüfst alles, bevor gespeichert wird.
      </p>
      <DictationInput s={sp} placeholder="Was ist passiert?" rows={5} />
      {offline && (
        <div className="note small">
          Ohne Netz kann Claude den Text nicht auswerten. Du kannst ihn als Tagebuch-Notiz speichern, dann geht nichts verloren.
          {" "}<button className="link" onClick={() => { setOffline(!navigator.onLine); if (navigator.onLine) void analyse(); }}>Erneut versuchen</button>
        </div>
      )}
      <Busy on={busy === "lesen"}>Claude erkennt die Einträge …</Busy>
      <ErrorBox error={err ?? sp.err} />
    </Sheet>
  );
}

function DraftCard({ d, horses, onChange }: { d: Draft; horses: Horse[]; onChange: (p: Partial<Draft>) => void }) {
  const f = d.f;
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => onChange({ f: { ...f, [k]: e.target.value } });
  const P = "nicht genannt";
  const p = d.include ? problem(d) : null;
  const self = f.done_by === "selbst";
  const unitPriceCalc = (q: string, u: string) => {
    const a = num(q), b = num(u);
    return a != null && b != null && !isNaN(a) && !isNaN(b) ? eurStr(Math.round(a * b * 100) / 100) : null;
  };

  return (
    <div className={`card dictate-card ${d.include ? "" : "off"}`}>
      <div className="dictate-head">
        <button type="button" className={`dictate-check ${d.include ? "on" : ""}`} onClick={() => onChange({ include: !d.include })}
          aria-pressed={d.include} aria-label={d.include ? "Wird gespeichert, tippen zum Überspringen" : "Wird übersprungen, tippen zum Speichern"}>
          {d.include ? "✓" : ""}
        </button>
        <select className="dictate-art" value={d.art} onChange={(e) => onChange({ art: e.target.value as Art })} aria-label="Art des Eintrags">
          {ART_KEYS.map((k) => <option key={k} value={k}>{ARTS[k].icon} {ARTS[k].label}</option>)}
        </select>
      </div>
      {d.include && (
        <>
          <div className="row2">
            <Field label="Datum"><input type="date" value={f.date} onChange={set("date")} /></Field>
            {(horses.length > 1 || d.art === "kauf") && (
              <Field label={d.art === "kauf" ? "Für" : "Tier"}>
                <select value={d.horseId} onChange={(e) => onChange({ horseId: e.target.value })}>
                  {d.art === "kauf" && <option value="">Alle Tiere / Stall</option>}
                  {horses.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                </select>
              </Field>
            )}
          </div>

          {d.art === "training" && (
            <>
              <Field label="Dauer (Minuten)"><input inputMode="numeric" value={f.duration} onChange={set("duration")} placeholder={P} /></Field>
              <Field label="Wie war's?">
                <div className="chips">
                  {["😣", "😕", "😐", "🙂", "🤩"].map((m, i) => (
                    <button key={m} type="button" className={`chip ${f.mood === i + 1 ? "on" : ""}`} onClick={() => onChange({ f: { ...f, mood: f.mood === i + 1 ? null : i + 1 } })}>{m}</button>
                  ))}
                </div>
              </Field>
            </>
          )}

          {d.art === "tierarzt" && (
            <>
              <div className="row2">
                <Field label="Art">
                  <select value={f.health_type} onChange={set("health_type")}>{Object.entries(HEALTH_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                </Field>
                <Field label="Anlass">
                  <input list="dictate-reasons" value={f.reason} onChange={set("reason")} placeholder={P} />
                  <datalist id="dictate-reasons">{REASONS.map((x) => <option key={x} value={x} />)}</datalist>
                </Field>
              </div>
              <div className="row2">
                <Field label="Praxis"><input value={f.practice} onChange={set("practice")} placeholder={P} /></Field>
                <Field label="Tierärztin/Tierarzt"><input value={f.vet} onChange={set("vet")} placeholder={P} /></Field>
              </div>
              <Field label="Befund / Diagnose"><textarea rows={2} value={f.diagnosis} onChange={set("diagnosis")} placeholder={P} /></Field>
              <Field label="Maßnahmen"><textarea rows={2} value={f.treatment} onChange={set("treatment")} placeholder={P} /></Field>
              <Field label="Medikamente" hint="Eine Zeile pro Medikament: Name – Dosis – Dauer"><textarea rows={2} value={f.meds} onChange={set("meds")} placeholder={P} /></Field>
              <div className="row2">
                <Field label="Kosten (€)"><input inputMode="decimal" value={f.cost} onChange={set("cost")} placeholder={P} /></Field>
                <Field label="Kontrolltermin"><input type="date" value={f.next_date} onChange={set("next_date")} /></Field>
              </div>
            </>
          )}

          {d.art === "hufpflege" && (
            <>
              <div className="row2">
                <Field label="Wer">
                  <select value={f.done_by} onChange={set("done_by")}>
                    <option value="schmied">Hufschmied</option><option value="hufpfleger">Hufpfleger</option><option value="selbst">Selbst</option>
                  </select>
                </Field>
                {!self && <Field label="Name"><input value={f.farrier_name} onChange={set("farrier_name")} placeholder={P} /></Field>}
              </div>
              <Field label="Was wurde gemacht?">
                <div className="chips">
                  {HOOF_MEASURES.map((m) => (
                    <button key={m} type="button" className={`chip ${d.measures.includes(m) ? "on" : ""}`}
                      onClick={() => onChange({ measures: d.measures.includes(m) ? d.measures.filter((x) => x !== m) : [...d.measures, m] })}>{m}</button>
                  ))}
                </div>
              </Field>
              {(f.vl || f.vr || f.hl || f.hr) && (
                <div className="row2">
                  <Field label="Vorne links"><input value={f.vl} onChange={set("vl")} /></Field>
                  <Field label="Vorne rechts"><input value={f.vr} onChange={set("vr")} /></Field>
                  <Field label="Hinten links"><input value={f.hl} onChange={set("hl")} /></Field>
                  <Field label="Hinten rechts"><input value={f.hr} onChange={set("hr")} /></Field>
                </div>
              )}
              <div className="row2">
                {!self && <Field label="Kosten (€)"><input inputMode="decimal" value={f.cost} onChange={set("cost")} placeholder={P} /></Field>}
                <Field label="Nächster Termin" hint="Leer = nach Intervall"><input type="date" value={f.next_date} onChange={set("next_date")} /></Field>
              </div>
            </>
          )}

          {d.art === "kauf" && (
            <>
              <Field label="Was?">
                <div className="chips">
                  {ITEM_KEYS.map((k) => (
                    <button key={k} type="button" className={`chip ${f.item === k ? "on" : ""}`}
                      onClick={() => onChange({ f: { ...f, item: k, unit: ITEMS[k].units.includes(f.unit) ? f.unit : ITEMS[k].units[0] } })}>{ITEMS[k].icon} {ITEMS[k].label}</button>
                  ))}
                </div>
              </Field>
              {f.item === "sonstiges" && <Field label="Bezeichnung"><input value={f.label} onChange={set("label")} placeholder={P} /></Field>}
              <Field label="Händler / Landwirt"><input value={f.practice} onChange={set("practice")} placeholder={P} /></Field>
              <div className="row2">
                <Field label="Menge"><input inputMode="decimal" value={f.quantity} placeholder={P}
                  onChange={(e) => onChange({ f: { ...f, quantity: e.target.value, cost: unitPriceCalc(e.target.value, f.unit_price) ?? f.cost } })} /></Field>
                <Field label="Einheit">
                  <select value={f.unit} onChange={set("unit")}>{[...new Set([...ITEMS[f.item].units, f.unit])].map((u) => <option key={u} value={u}>{u}</option>)}</select>
                </Field>
              </div>
              <div className="row2">
                <Field label={`Preis je ${f.unit} (€)`}><input inputMode="decimal" value={f.unit_price} placeholder={P}
                  onChange={(e) => onChange({ f: { ...f, unit_price: e.target.value, cost: unitPriceCalc(f.quantity, e.target.value) ?? f.cost } })} /></Field>
                <Field label="Gesamtpreis (€)"><input inputMode="decimal" value={f.cost} onChange={set("cost")} placeholder={P} /></Field>
              </div>
            </>
          )}

          {d.art === "gewicht" && (
            <div className="row2">
              <Field label="Gewicht (kg)"><input inputMode="decimal" value={f.weight} onChange={set("weight")} placeholder={P} /></Field>
              <Field label="Bauchumfang (cm)"><input inputMode="decimal" value={f.girth} onChange={set("girth")} placeholder={P} /></Field>
            </div>
          )}

          <Field label={d.art === "notiz" ? "Text" : "Notizen"}>
            <textarea rows={d.art === "notiz" ? 4 : 2} value={f.note} onChange={set("note")} placeholder={d.art === "notiz" ? "" : P} />
          </Field>
          {p && <div className="error small">{p}</div>}
        </>
      )}
    </div>
  );
}
