import { ReactElement, useEffect, useMemo, useRef, useState } from "react";
import {
  addDays, addPhotos, ai, AiMessage, daysUntil, fmtDate, fmtEur, HealthRecord, HoofCare, Horse, Invoice, InvoiceAI,
  must, refreshAll, sb, today, useData, useSignedUrl, Weight,
} from "../lib/supabase";
import HoofCheckPanel, { HOOF_NAMES, HoofKey, useHoofStatus } from "./HoofCheck";
import BodyCheckPanel, { useBodyChecks } from "./BodyCheck";
import { queuePhotos, saveEntry } from "../lib/offline";
import ShareSheet from "../components/ShareSheet";
import HoofCompare from "./HoofCompare";
import Deworming from "./Deworming";
import { nextDeworming } from "../lib/deworming";
import { Busy, Empty, ErrorBox, Field, FilePick, HorseshoeIcon, MediaStrip, PendingPhotos, Segmented, Sheet } from "../components/ui";

type Seg = "uebersicht" | "tierarzt" | "huf" | "hufcheck" | "wurmkur" | "rechnungen" | "gewicht" | "fragen";

export const HEALTH_TYPES: Record<string, string> = {
  tierarzt: "Tierarzt", impfung: "Impfung", wurmkur: "Wurmkur", zahn: "Zahnkontrolle", krankheit: "Krankheit", sonstiges: "Sonstiges",
};
export const REASONS = ["Routine", "Impfung", "Zahnkontrolle", "Lahmheit", "Kolik", "Verletzung", "Hufrehe", "Husten", "Haut", "Augen", "Sonstiges"];
export const HOOF_MEASURES = ["Ausschneiden", "Raspeln", "Beschlag", "Hufschuhe", "Strahlpflege", "Hufrehe-Kontrolle", "Hufgeschwür", "Röntgen"];

export default function Health({ horse, horses }: { horse: Horse; horses: Horse[] }) {
  const [seg, setSeg] = useState<Seg>("uebersicht");
  // Über einen Knopf der Übersicht geöffnet: Rückweg anbieten.
  const [fromOverview, setFromOverview] = useState(false);
  const pick = (s: Seg) => { setSeg(s); setFromOverview(false); };
  const open = (s: Seg) => { setSeg(s); setFromOverview(true); window.scrollTo(0, 0); };
  return (
    <>
      <div className="page-head"><h1>Gesundheit</h1></div>
      <Segmented value={seg} onChange={pick} options={[
        { value: "uebersicht", label: "Übersicht" }, { value: "tierarzt", label: "Tierarzt" }, { value: "huf", label: "Hufe" }, { value: "hufcheck", label: "KI-Checks" },
        { value: "wurmkur", label: "Wurmkur" }, { value: "rechnungen", label: "Dokumente" }, { value: "gewicht", label: "Gewicht" }, { value: "fragen", label: "Fragen" },
      ]} />
      {fromOverview && <button className="link" onClick={() => pick("uebersicht")}>‹ Zurück zur Übersicht</button>}
      {seg === "uebersicht" && <Overview horse={horse} go={open} />}
      {seg === "tierarzt" && <VetList horse={horse} />}
      {seg === "huf" && <HoofList horse={horse} />}
      {seg === "hufcheck" && <ChecksHub horse={horse} />}
      {seg === "wurmkur" && <Deworming horse={horse} horses={horses} />}
      {seg === "rechnungen" && <Invoices horse={horse} />}
      {seg === "gewicht" && <Weights horse={horse} />}
      {seg === "fragen" && <Ask horse={horse} />}
    </>
  );
}

// ---------- Übersicht ----------

export function useDue(horse: Horse) {
  return useData(async () => {
    const [health, hoof] = await Promise.all([
      must<HealthRecord[]>(sb.from("health_records").select("*").eq("horse_id", horse.id).order("date", { ascending: false })),
      must<HoofCare[]>(sb.from("hoof_care").select("*").eq("horse_id", horse.id).order("date", { ascending: false })),
    ]);
    const due: { label: string; date: string; days: number }[] = [];
    const lastHoof = hoof[0];
    if (lastHoof) {
      const d = lastHoof.next_date ?? addDays(lastHoof.date, horse.hoof_interval_weeks * 7);
      due.push({ label: "Hufpflege", date: d, days: daysUntil(d) });
    }
    const lastWorm = health.find((h) => h.type === "wurmkur");
    if (lastWorm) {
      const d = nextDeworming(horse, lastWorm);
      due.push({ label: "Wurmkur", date: d, days: daysUntil(d) });
    }
    // je Typ nur den jüngsten Kontrolltermin
    const seen = new Set<string>();
    for (const h of health) {
      if (!h.next_date || h.type === "wurmkur") continue;
      const key = h.type + (h.reason ?? "");
      if (seen.has(key)) continue;
      seen.add(key);
      if (health.some((x) => x.type === h.type && x.date > h.date && (x.reason ?? "") === (h.reason ?? ""))) continue;
      const typ = HEALTH_TYPES[h.type] ?? h.type;
      due.push({ label: h.reason && h.reason !== typ ? `${typ} · ${h.reason}` : typ, date: h.next_date, days: daysUntil(h.next_date) });
    }
    due.sort((a, b) => a.date.localeCompare(b.date));
    const year = new Date().getFullYear().toString();
    const cost = [...health, ...hoof].filter((x) => x.date.startsWith(year)).reduce((s, x) => s + (Number(x.cost_eur) || 0), 0);
    return { due, cost, health, hoof };
  }, [horse.id, horse.hoof_interval_weeks, horse.birth_date]);
}

function Overview({ horse, go }: { horse: Horse; go: (s: Seg) => void }) {
  const d = useDue(horse);
  const [form, setForm] = useState<"vet" | "hoof" | null>(null);
  return (
    <>
      <div className="actions grid4">
        <button className="btn secondary" onClick={() => go("rechnungen")}>＋ Dokument</button>
        <button className="btn secondary" onClick={() => setForm("vet")}>＋ Tierarztbesuch</button>
        <button className="btn secondary" onClick={() => setForm("hoof")}>＋ Hufpflege</button>
        <button className="btn secondary" onClick={() => go("hufcheck")}>＋ KI-Check</button>
      </div>
      <HoofStatusCard horse={horse} go={go} />
      <ErrorBox error={d.error} />
      <div className="card">
        <h3>Fällig</h3>
        {d.data?.due.length === 0 && <p className="muted">Keine Termine. Trage Hufpflege oder Kontrolltermine ein, dann erinnert dich das Hufbuch hier.</p>}
        {d.data?.due.map((x) => (
          <div key={x.label + x.date} className="due-row">
            <span>{x.label}</span>
            <span className={x.days < 0 ? "overdue" : x.days <= 7 ? "soon" : "muted"}>
              {fmtDate(x.date)} · {x.days < 0 ? `${-x.days} Tage überfällig` : x.days === 0 ? "heute" : `in ${x.days} Tagen`}
            </span>
          </div>
        ))}
      </div>
      <div className="card">
        <h3>Kosten {new Date().getFullYear()}</h3>
        <div className="big-num">{fmtEur(d.data?.cost ?? 0)}</div>
        <div className="muted small">Tierarzt und Hufpflege zusammen</div>
      </div>
      {form === "vet" && <VetForm horse={horse} onClose={() => setForm(null)} />}
      {form === "hoof" && <HoofForm horse={horse} onClose={() => setForm(null)} />}
    </>
  );
}

type HubSeg = "hufe" | "haltung" | "zaehne";
function ChecksHub({ horse }: { horse: Horse }) {
  const [s, setS] = useState<HubSeg>(() => (sessionStorage.getItem("checks-hub") as HubSeg) || "hufe");
  const pick = (v: HubSeg) => { setS(v); sessionStorage.setItem("checks-hub", v); };
  return (
    <>
      <Segmented value={s} onChange={pick} options={[{ value: "hufe", label: <><HorseshoeIcon /> Hufe</> }, { value: "haltung", label: "🐴 Haltung" }, { value: "zaehne", label: "🦷 Zähne" }]} />
      {s === "hufe" && <HoofCheckPanel horse={horse} />}
      {s === "haltung" && <BodyCheckPanel key="haltung" horse={horse} kind="haltung" />}
      {s === "zaehne" && <BodyCheckPanel key="zaehne" horse={horse} kind="zaehne" />}
    </>
  );
}

function HoofStatusCard({ horse, go }: { horse: Horse; go: (s: Seg) => void }) {
  const st = useHoofStatus(horse.id);
  const body = useBodyChecks(horse.id);
  const keys = Object.keys(HOOF_NAMES) as HoofKey[];
  const latest = (kind: string) => (body.data ?? []).find((c) => c.kind === kind && c.status === "fertig");
  const haltung = latest("haltung"), zaehne = latest("zaehne");
  if (!keys.some((k) => st[k]) && !haltung && !zaehne) return null;
  const red = [...keys.filter((k) => st[k]?.ampel === "rot").map((k) => HOOF_NAMES[k]), ...(haltung?.ampel === "rot" ? ["Haltung"] : []), ...(zaehne?.ampel === "rot" ? ["Zähne"] : [])];
  return (
    <div className="card tap" onClick={() => go("hufcheck")}>
      <h3>Letzte KI-Checks</h3>
      <div className="hoof-dots">
        {keys.map((k) => <span key={k} className="small"><span className={`dot ${st[k]?.ampel ?? "leer"}`} /> {HOOF_NAMES[k]}</span>)}
        <span className="small"><span className={`dot ${haltung?.ampel ?? "leer"}`} /> Haltung{haltung ? ` · ${fmtDate(haltung.date)}` : ""}</span>
        <span className="small"><span className={`dot ${zaehne?.ampel ?? "leer"}`} /> Zähne{zaehne ? ` · ${fmtDate(zaehne.date)}` : ""}</span>
      </div>
      {red.length > 0 && <div className="warn small">Rot bei {red.join(", ")}. Hast du den Tierarzt schon erreicht?</div>}
    </div>
  );
}

// ---------- Tierarzt ----------

/** Öffnet das Original (Rechnung oder Befund), aus dem ein Eintrag stammt. */
function SourceLink({ path }: { path: string }) {
  const url = useSignedUrl(path);
  if (!url) return <div className="muted small">📄 Dokument wird geladen …</div>;
  return <div><a className="link small" href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>📄 Dokument öffnen</a></div>;
}

function VetList({ horse }: { horse: Horse }) {
  const list = useData(() => must<(HealthRecord & { invoices: { file_path: string } | null })[]>(sb.from("health_records").select("*, invoices(file_path)").eq("horse_id", horse.id).order("date", { ascending: false })), [horse.id]);
  const [edit, setEdit] = useState<HealthRecord | "new" | null>(null);
  const [share, setShare] = useState<HealthRecord | null>(null);
  return (
    <>
      <button className="btn secondary" onClick={() => setEdit("new")}>＋ Eintrag</button>
      <ErrorBox error={list.error} />
      {list.data?.length === 0 && <Empty>Noch keine Tierarzt-Einträge. Tipp: Alte Rechnungen findest du unter „Dokumente“.</Empty>}
      {list.data?.map((h) => (
        <div key={h.id} className="card tap" onClick={() => setEdit(h)}>
          <div className="goal-head">
            <strong>{fmtDate(h.date)} · {HEALTH_TYPES[h.type] ?? h.type}</strong>
            <span className="muted">{fmtEur(h.cost_eur)}</span>
          </div>
          {(h.reason || h.practice) && <div className="muted small">{[h.reason, h.practice, h.vet].filter(Boolean).join(" · ")}</div>}
          {h.diagnosis && <p><strong>Befund:</strong> {h.diagnosis}</p>}
          {h.treatment && <p><strong>Maßnahmen:</strong> {h.treatment}</p>}
          {!!h.medications?.length && <p><strong>Medikamente:</strong> {h.medications.map((m) => [m.name, m.dosis, m.dauer].filter(Boolean).join(" ")).join("; ")}</p>}
          {h.next_date && <div className="muted small">Kontrolle: {fmtDate(h.next_date)}</div>}
          {h.invoices && <SourceLink path={h.invoices.file_path} />}
          <button className="link small" onClick={(e) => { e.stopPropagation(); setShare(h); }}>📤 Teilen</button>
        </div>
      ))}
      {edit && <VetForm horse={horse} record={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
      {share && <ShareSheet horse={horse} title={`${HEALTH_TYPES[share.type] ?? share.type} · ${fmtDate(share.date)}`} text={vetText(horse, share)} paths={[]} onClose={() => setShare(null)} />}
    </>
  );
}

function vetText(horse: Horse, h: HealthRecord) {
  return [
    `Hallo, hier die Angaben zu ${horse.name}${horse.breed ? ` (${horse.breed})` : ""}:`,
    ``,
    `${HEALTH_TYPES[h.type] ?? h.type} am ${fmtDate(h.date)}${h.reason ? ` · ${h.reason}` : ""}`,
    [h.practice, h.vet].filter(Boolean).join(", ") || null,
    h.diagnosis ? `Befund: ${h.diagnosis}` : null,
    h.treatment ? `Maßnahmen: ${h.treatment}` : null,
    h.medications?.length ? `Medikamente: ${h.medications.map((m) => [m.name, m.dosis, m.dauer].filter(Boolean).join(" ")).join("; ")}` : null,
    h.next_date ? `Kontrolle: ${fmtDate(h.next_date)}` : null,
    h.notes ? `Notiz: ${h.notes}` : null,
  ].filter((x) => x !== null).join("\n");
}

function hoofText(horse: Horse, h: HoofCare) {
  const who = h.done_by === "selbst" ? "selbst" : h.farrier_name || (h.done_by === "schmied" ? "Hufschmied" : "Hufpfleger");
  return [
    `Hallo, hier die letzte Hufpflege von ${horse.name}${horse.breed ? ` (${horse.breed})` : ""}:`,
    ``,
    `${fmtDate(h.date)} · ${who}`,
    h.measures?.length ? `Gemacht: ${h.measures.join(", ")}` : null,
    ...([["Vorne links", h.finding_vl], ["Vorne rechts", h.finding_vr], ["Hinten links", h.finding_hl], ["Hinten rechts", h.finding_hr]] as const)
      .filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    h.notes ? `Notiz: ${h.notes}` : null,
    h.next_date ? `Nächster Termin: ${fmtDate(h.next_date)}` : null,
  ].filter((x) => x !== null).join("\n");
}

function medsToText(m: HealthRecord["medications"]) {
  return (m ?? []).map((x) => [x.name, x.dosis, x.dauer].filter(Boolean).join(" – ")).join("\n");
}
function textToMeds(t: string) {
  return t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [name, dosis, dauer] = l.split(/\s+[–-]\s+/);
    return { name, dosis: dosis ?? null, dauer: dauer ?? null };
  });
}

export function VetForm({ horse, record, prefill, invoiceId, onClose, onSaved }: {
  horse: Horse; record?: HealthRecord; prefill?: Partial<HealthRecord>; invoiceId?: string; onClose: () => void; onSaved?: () => void;
}) {
  const r = { ...prefill, ...record };
  const [f, setF] = useState({
    date: r.date ?? today(), type: r.type ?? "tierarzt", practice: r.practice ?? "", vet: r.vet ?? "", reason: r.reason ?? "",
    diagnosis: r.diagnosis ?? "", treatment: r.treatment ?? "", meds: medsToText(r.medications ?? []),
    cost: r.cost_eur?.toString() ?? "", next_date: r.next_date ?? "", notes: r.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save() {
    setBusy(true); setErr(null);
    try {
      const row = {
        horse_id: horse.id, date: f.date, type: f.type, practice: f.practice || null, vet: f.vet || null, reason: f.reason || null,
        diagnosis: f.diagnosis || null, treatment: f.treatment || null, medications: textToMeds(f.meds),
        cost_eur: f.cost ? Number(f.cost.replace(",", ".")) : null, next_date: f.next_date || null, notes: f.notes || null,
        ...(invoiceId ? { invoice_id: invoiceId } : {}),
      };
      await saveEntry({
        label: `Tierarzt · ${HEALTH_TYPES[f.type] ?? f.type}`, horseId: horse.id, photos: [],
        ops: [{ table: "health_records", op: record ? "update" : "insert", row: { id: record?.id ?? crypto.randomUUID(), ...row } }],
      });
      refreshAll(); onSaved?.(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  async function del() {
    if (!record || !confirm("Eintrag löschen?")) return;
    await must(sb.from("health_records").delete().eq("id", record.id));
    refreshAll(); onClose();
  }

  return (
    <Sheet title={record ? "Tierarzt-Eintrag" : "Neuer Tierarzt-Eintrag"} onClose={onClose} footer={<button className="btn" disabled={busy} onClick={save}>{busy ? "Speichert …" : "Speichern"}</button>}>
      <div className="row2">
        <Field label="Datum"><input type="date" value={f.date} onChange={set("date")} /></Field>
        <Field label="Art">
          <select value={f.type} onChange={set("type")}>{Object.entries(HEALTH_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
      </div>
      <Field label="Anlass">
        <input list="reasons" value={f.reason} onChange={set("reason")} />
        <datalist id="reasons">{REASONS.map((x) => <option key={x} value={x} />)}</datalist>
      </Field>
      <div className="row2">
        <Field label="Praxis"><input value={f.practice} onChange={set("practice")} /></Field>
        <Field label="Tierärztin/Tierarzt"><input value={f.vet} onChange={set("vet")} /></Field>
      </div>
      <Field label="Befund / Diagnose"><textarea rows={2} value={f.diagnosis} onChange={set("diagnosis")} /></Field>
      <Field label="Maßnahmen"><textarea rows={2} value={f.treatment} onChange={set("treatment")} /></Field>
      <Field label="Medikamente" hint="Eine Zeile pro Medikament: Name – Dosis – Dauer"><textarea rows={2} value={f.meds} onChange={set("meds")} /></Field>
      <div className="row2">
        <Field label="Kosten (€)"><input inputMode="decimal" value={f.cost} onChange={set("cost")} /></Field>
        <Field label="Kontrolltermin"><input type="date" value={f.next_date} onChange={set("next_date")} /></Field>
      </div>
      <Field label="Notizen" hint="z. B. was der Tierarzt mündlich gesagt hat"><textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
      <ErrorBox error={err} />
      {record && <button className="link danger" onClick={del}>Eintrag löschen</button>}
    </Sheet>
  );
}

// ---------- Hufpflege ----------

function HoofList({ horse }: { horse: Horse }) {
  const list = useData(() => must<HoofCare[]>(sb.from("hoof_care").select("*").eq("horse_id", horse.id).order("date", { ascending: false })), [horse.id]);
  const [edit, setEdit] = useState<HoofCare | "new" | null>(null);
  const [share, setShare] = useState<HoofCare | null>(null);
  const [compare, setCompare] = useState(false);
  const shareMedia = useData(async () => share ? must<{ path: string }[]>(sb.from("media").select("path").eq("ref_type", "hoof").eq("ref_id", share.id).order("taken_at")) : [], [share?.id]);
  return (
    <>
      <div className="btn-row">
        <button className="btn secondary" onClick={() => setEdit("new")}>＋ Hufpflege</button>
        <button className="btn secondary" onClick={() => setCompare(true)}>⇆ Fotos vergleichen</button>
      </div>
      <ErrorBox error={list.error} />
      {list.data?.length === 0 && <Empty>Noch keine Hufpflege eingetragen. Intervall: alle {horse.hoof_interval_weeks} Wochen.</Empty>}
      {list.data?.map((h) => (
        <div key={h.id} className="card tap" onClick={() => setEdit(h)}>
          <div className="goal-head">
            <strong>{fmtDate(h.date)} · {h.done_by === "selbst" ? "selbst" : h.farrier_name || (h.done_by === "schmied" ? "Hufschmied" : "Hufpfleger")}</strong>
            <span className="muted">{fmtEur(h.cost_eur)}</span>
          </div>
          {!!h.measures?.length && <div className="chips small">{h.measures.map((m) => <span key={m} className="chip">{m}</span>)}</div>}
          {[["VL", h.finding_vl], ["VR", h.finding_vr], ["HL", h.finding_hl], ["HR", h.finding_hr]].filter(([, v]) => v).map(([k, v]) => <div key={k} className="small"><strong>{k}:</strong> {v}</div>)}
          {h.notes && <p>{h.notes}</p>}
          <MediaStrip refType="hoof" refId={h.id} />
          <button className="link small" onClick={(e) => { e.stopPropagation(); setShare(h); }}>📤 Teilen</button>
        </div>
      ))}
      {edit && <HoofForm horse={horse} record={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
      {share && shareMedia.data && <ShareSheet horse={horse} title={`Hufpflege · ${fmtDate(share.date)}`} text={hoofText(horse, share)} paths={shareMedia.data.map((m) => m.path)} onClose={() => setShare(null)} />}
      {compare && <Sheet title="Huf-Fotos vergleichen" onClose={() => setCompare(false)}><HoofCompare horse={horse} /></Sheet>}
    </>
  );
}

export function HoofForm({ horse, record, prefill, invoiceId, onClose, onSaved }: {
  horse: Horse; record?: HoofCare; prefill?: Partial<HoofCare>; invoiceId?: string; onClose: () => void; onSaved?: () => void;
}) {
  const r = { ...prefill, ...record };
  const [f, setF] = useState({
    date: r.date ?? today(), done_by: r.done_by ?? "schmied", farrier_name: r.farrier_name ?? "",
    vl: r.finding_vl ?? "", vr: r.finding_vr ?? "", hl: r.finding_hl ?? "", hr: r.finding_hr ?? "",
    cost: r.cost_eur?.toString() ?? "", next_date: r.next_date ?? "", notes: r.notes ?? "",
  });
  const [measures, setMeasures] = useState<string[]>(r.measures ?? ["Ausschneiden"]);
  const [photos, setPhotos] = useState<File[]>([]);
  const [details, setDetails] = useState(!!(r.finding_vl || r.finding_vr || r.finding_hl || r.finding_hr));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const self = f.done_by === "selbst";

  async function save() {
    setBusy(true); setErr(null);
    try {
      const row = {
        horse_id: horse.id, date: f.date, done_by: f.done_by, farrier_name: f.farrier_name || null, measures,
        finding_vl: f.vl || null, finding_vr: f.vr || null, finding_hl: f.hl || null, finding_hr: f.hr || null,
        cost_eur: !self && f.cost ? Number(f.cost.replace(",", ".")) : null,
        next_date: f.next_date || addDays(f.date, horse.hoof_interval_weeks * 7), notes: f.notes || null,
        ...(invoiceId ? { invoice_id: invoiceId } : {}),
      };
      const id = record?.id ?? crypto.randomUUID();
      await saveEntry({
        label: "Hufpflege", horseId: horse.id,
        ops: [{ table: "hoof_care", op: record ? "update" : "insert", row: { id, ...row } }],
        photos: await queuePhotos(photos, "fotos", { horseId: horse.id, refType: "hoof", refId: id }),
        preview: { date: f.date + "T12:00:00", text: measures.join(", ") || null },
      });
      refreshAll(); onSaved?.(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  async function del() {
    if (!record || !confirm("Eintrag löschen?")) return;
    await must(sb.from("hoof_care").delete().eq("id", record.id));
    refreshAll(); onClose();
  }

  return (
    <Sheet title="Hufpflege" onClose={onClose} footer={<button className="btn" disabled={busy} onClick={save}>{busy ? "Speichert …" : "Speichern"}</button>}>
      <Segmented value={f.done_by} onChange={(v) => setF({ ...f, done_by: v })} options={[
        { value: "schmied", label: "Hufschmied" }, { value: "hufpfleger", label: "Hufpfleger" }, { value: "selbst", label: "Selbst" },
      ]} />
      <div className="row2">
        <Field label="Datum"><input type="date" value={f.date} onChange={set("date")} /></Field>
        {!self && <Field label="Name"><input value={f.farrier_name} onChange={set("farrier_name")} /></Field>}
      </div>
      <h3>Was wurde gemacht?</h3>
      <div className="chips">
        {HOOF_MEASURES.map((m) => (
          <button key={m} className={`chip ${measures.includes(m) ? "on" : ""}`} onClick={() => setMeasures(measures.includes(m) ? measures.filter((x) => x !== m) : [...measures, m])}>{m}</button>
        ))}
      </div>
      {!details ? <button className="link" onClick={() => setDetails(true)}>＋ Befund je Huf</button> : (
        <div className="row2">
          <Field label="Vorne links"><input value={f.vl} onChange={set("vl")} /></Field>
          <Field label="Vorne rechts"><input value={f.vr} onChange={set("vr")} /></Field>
          <Field label="Hinten links"><input value={f.hl} onChange={set("hl")} /></Field>
          <Field label="Hinten rechts"><input value={f.hr} onChange={set("hr")} /></Field>
        </div>
      )}
      <div className="row2">
        {!self && <Field label="Kosten (€)"><input inputMode="decimal" value={f.cost} onChange={set("cost")} /></Field>}
        <Field label="Nächster Termin" hint={`Leer = in ${horse.hoof_interval_weeks} Wochen`}><input type="date" value={f.next_date} onChange={set("next_date")} /></Field>
      </div>
      <Field label="Notizen"><textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
      <PendingPhotos files={photos} onRemove={(i) => setPhotos(photos.filter((_, j) => j !== i))} />
      <FilePick label="📷 Fotos vorher/nachher" onFiles={(x) => setPhotos([...photos, ...x])} />
      <ErrorBox error={err} />
      {record && <button className="link danger" onClick={del}>Eintrag löschen</button>}
    </Sheet>
  );
}

// ---------- Dokumente ----------

function Invoices({ horse }: { horse: Horse }) {
  const list = useData(() => must<Invoice[]>(sb.from("invoices").select("*").eq("horse_id", horse.id).order("invoice_date", { ascending: false, nullsFirst: true })), [horse.id]);
  const [progress, setProgress] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [review, setReview] = useState<Invoice | null>(null);

  async function retry(inv: Invoice) {
    setProgress("KI liest aus …"); setErr(null);
    try { await ai({ action: "scan_invoice", invoice_id: inv.id }); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setProgress(null); refreshAll();
  }

  const open = (list.data ?? []).filter((x) => x.status !== "geprueft");
  const done = (list.data ?? []).filter((x) => x.status === "geprueft");

  return (
    <>
      <div className="card">
        <p className="muted small">Dokumente kommen aus Paperless: dort einscannen und den Tag für {horse.name} vergeben, dann erscheinen sie hier. Mit „Jetzt auslesen“ liest die KI Datum, Praxis, Befund, Leistungen, Medikamente und Betrag aus. Du prüfst und bestätigst. Das Auslesen ist auf Rechnungen ausgelegt.</p>
      </div>
      <Busy on={!!progress}>{progress}</Busy>
      <ErrorBox error={err ?? list.error} />
      {open.length > 0 && <h3>Zu prüfen ({open.length})</h3>}
      {open.map((inv) => (
        <div key={inv.id} className="card tap" onClick={() => inv.ai_data ? setReview(inv) : undefined}>
          <div className="goal-head">
            <strong>{inv.invoice_date ? fmtDate(inv.invoice_date) : "Datum unbekannt"} · {inv.practice ?? "…"}</strong>
            <span className="muted">{fmtEur(inv.amount_eur)}</span>
          </div>
          {inv.status === "duplikat" && <div className="warn small">Mögliches Duplikat: gleiches Datum, gleiche Praxis, gleicher Betrag.</div>}
          {inv.ai_data ? <div className="muted small">{inv.ai_data.zusammenfassung} · Tippen zum Prüfen</div> : (
            <div className="small">Noch nicht ausgelesen. <button className="link" onClick={(e) => { e.stopPropagation(); retry(inv); }}>Jetzt auslesen</button></div>
          )}
        </div>
      ))}
      {done.length > 0 && <h3>Erledigt</h3>}
      {done.map((inv) => (
        <div key={inv.id} className="card tap dim" onClick={() => setReview(inv)}>
          <div className="goal-head">
            <strong>{fmtDate(inv.invoice_date)} · {inv.practice ?? "–"}</strong>
            <span className="muted">{fmtEur(inv.amount_eur)}</span>
          </div>
        </div>
      ))}
      {list.data?.length === 0 && !progress && <Empty>Noch keine Dokumente.</Empty>}
      {review && <InvoiceReview horse={horse} inv={review} onClose={() => setReview(null)} />}
    </>
  );
}

function InvoiceReview({ horse, inv, onClose }: { horse: Horse; inv: Invoice; onClose: () => void }) {
  const url = useSignedUrl(inv.file_path);
  const a = inv.ai_data as InvoiceAI | null;
  const [kind, setKind] = useState<"tierarzt" | "hufpflege">(a?.art === "hufpflege" ? "hufpflege" : "tierarzt");
  const [form, setForm] = useState(false);
  const markDone = async () => { await must(sb.from("invoices").update({ status: "geprueft" }).eq("id", inv.id)); refreshAll(); };

  // „Abbrechen“ im Formular führt zurück zum Dokument, Speichern schließt beides.
  const saved = () => { void markDone(); onClose(); };

  async function del() {
    if (!confirm("Dokument löschen? Daraus erstellte Einträge bleiben erhalten.")) return;
    await sb.storage.from("media").remove([inv.file_path]);
    await must(sb.from("invoices").delete().eq("id", inv.id));
    refreshAll(); onClose();
  }

  if (form && a) {
    const leistungen = a.leistungen.map((l) => l.bezeichnung).join(", ");
    return kind === "tierarzt" ? (
      <VetForm horse={horse} invoiceId={inv.id} onClose={() => setForm(false)} onSaved={saved} prefill={{
        date: a.datum ?? today(), type: /impf/i.test(a.anlass ?? leistungen) ? "impfung" : /wurm/i.test(a.anlass ?? leistungen) ? "wurmkur" : /zahn/i.test(a.anlass ?? leistungen) ? "zahn" : "tierarzt",
        practice: a.praxis, vet: a.tierarzt, reason: a.anlass, diagnosis: a.diagnose, treatment: leistungen,
        medications: a.medikamente, cost_eur: a.betrag_brutto, next_date: a.naechster_termin,
      }} />
    ) : (
      <HoofForm horse={horse} invoiceId={inv.id} onClose={() => setForm(false)} onSaved={saved} prefill={{
        date: a.datum ?? today(), done_by: "schmied", farrier_name: a.praxis ?? a.tierarzt,
        measures: a.hufpflege_massnahmen.length ? a.hufpflege_massnahmen : ["Ausschneiden"], cost_eur: a.betrag_brutto, next_date: a.naechster_termin,
      }} />
    );
  }

  return (
    <Sheet title="Dokument prüfen" onClose={onClose} footer={inv.status !== "geprueft" && a ? <button className="btn" onClick={() => setForm(true)}>Weiter: Eintrag anlegen</button> : undefined}>
      {url && (inv.mime === "application/pdf"
        ? <a className="btn secondary" href={url} target="_blank" rel="noreferrer">PDF öffnen</a>
        : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Dokument" className="invoice-img" /></a>)}
      {a && (
        <div className="card">
          <p><strong>{a.zusammenfassung}</strong></p>
          <dl className="kv">
            <dt>Datum</dt><dd>{fmtDate(a.datum)}</dd>
            <dt>Praxis</dt><dd>{a.praxis ?? "–"}</dd>
            {a.tierarzt && <><dt>Tierarzt</dt><dd>{a.tierarzt}</dd></>}
            {a.tier_name && <><dt>Tier</dt><dd>{a.tier_name}{a.tier_name.toLowerCase() !== horse.name.toLowerCase() ? " ⚠︎ anderer Name" : ""}</dd></>}
            {a.anlass && <><dt>Anlass</dt><dd>{a.anlass}</dd></>}
            {a.diagnose && <><dt>Diagnose</dt><dd>{a.diagnose}</dd></>}
            <dt>Betrag</dt><dd>{fmtEur(a.betrag_brutto)}</dd>
            {a.naechster_termin && <><dt>Nächster Termin</dt><dd>{fmtDate(a.naechster_termin)}</dd></>}
          </dl>
          {a.leistungen.length > 0 && (<><h3>Leistungen</h3><ul>{a.leistungen.map((l, i) => <li key={i}>{l.bezeichnung}{l.betrag != null ? ` · ${fmtEur(l.betrag)}` : ""}</li>)}</ul></>)}
          {a.medikamente.length > 0 && (<><h3>Medikamente</h3><ul>{a.medikamente.map((m, i) => <li key={i}>{[m.name, m.dosis, m.dauer].filter(Boolean).join(" · ")}</li>)}</ul></>)}
        </div>
      )}
      {inv.status !== "geprueft" && a && (
        <>
          <h3>Als Eintrag speichern unter</h3>
          <Segmented value={kind} onChange={setKind} options={[{ value: "tierarzt", label: "Tierarzt" }, { value: "hufpflege", label: "Hufpflege" }]} />
          {inv.status === "duplikat" && <div className="warn">Dieses Dokument sieht wie ein Duplikat aus. Wenn ja, einfach löschen.</div>}
        </>
      )}
      <button className="link danger" onClick={del}>Dokument löschen</button>
    </Sheet>
  );
}

// ---------- Gewicht ----------

function Weights({ horse }: { horse: Horse }) {
  const list = useData(() => must<Weight[]>(sb.from("weights").select("*").eq("horse_id", horse.id).order("date", { ascending: false })), [horse.id]);
  const [f, setF] = useState({ date: today(), weight: "", girth: "", note: "" });
  const [err, setErr] = useState<string | null>(null);
  async function add() {
    if (!f.weight && !f.girth) { setErr("Gewicht oder Bauchumfang eintragen."); return; }
    setErr(null);
    try {
      await saveEntry({
        label: "Messung", horseId: horse.id, photos: [],
        ops: [
          { table: "weights", op: "insert", row: { id: crypto.randomUUID(), horse_id: horse.id, date: f.date, weight_kg: f.weight ? Number(f.weight.replace(",", ".")) : null, girth_cm: f.girth ? Number(f.girth.replace(",", ".")) : null, note: f.note || null } },
          ...(f.weight ? [{ table: "horses", op: "update" as const, row: { id: horse.id, weight_kg: Number(f.weight.replace(",", ".")) } }] : []),
        ],
      });
      setF({ date: today(), weight: "", girth: "", note: "" }); refreshAll();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  const pts = [...(list.data ?? [])].reverse();
  const series = (key: "weight_kg" | "girth_cm") => pts.filter((p) => p[key] != null).map((p) => ({ d: p.date, v: Number(p[key]) }));
  return (
    <>
      <p className="muted small">Gerade bei Ponys lohnt es sich, Gewicht oder Bauchumfang regelmäßig zu messen, um Verfettung früh zu sehen.</p>
      <Chart title="Gewicht (kg)" data={series("weight_kg")} />
      <Chart title="Bauchumfang (cm)" data={series("girth_cm")} />
      <div className="card">
        <div className="row2">
          <Field label="Datum"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Gewicht (kg)"><input inputMode="decimal" value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} /></Field>
        </div>
        <div className="row2">
          <Field label="Bauchumfang (cm)"><input inputMode="decimal" value={f.girth} onChange={(e) => setF({ ...f, girth: e.target.value })} /></Field>
          <Field label="Notiz"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        <ErrorBox error={err ?? list.error} />
        <button className="btn" onClick={add}>Messung speichern</button>
      </div>
      {list.data?.map((w) => (
        <div key={w.id} className="due-row">
          <span>{fmtDate(w.date)}</span>
          <span>{w.weight_kg != null ? `${w.weight_kg} kg` : ""}{w.weight_kg != null && w.girth_cm != null ? " · " : ""}{w.girth_cm != null ? `${w.girth_cm} cm` : ""}{w.note ? ` · ${w.note}` : ""}</span>
          <button className="link danger small" onClick={async () => { if (confirm("Messung löschen?")) { await must(sb.from("weights").delete().eq("id", w.id)); refreshAll(); } }}>×</button>
        </div>
      ))}
    </>
  );
}

function Chart({ title, data }: { title: string; data: { d: string; v: number }[] }) {
  if (data.length < 2) return null;
  const W = 320, H = 120, P = 24;
  const min = Math.min(...data.map((x) => x.v)), max = Math.max(...data.map((x) => x.v));
  const span = max - min || 1;
  const t0 = new Date(data[0].d).getTime(), t1 = new Date(data[data.length - 1].d).getTime() || t0 + 1;
  const x = (d: string) => P + ((new Date(d).getTime() - t0) / (t1 - t0 || 1)) * (W - 2 * P);
  const y = (v: number) => H - P - ((v - min) / span) * (H - 2 * P);
  const path = data.map((p, i) => `${i ? "L" : "M"}${x(p.d).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  return (
    <div className="card">
      <h3>{title}</h3>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={title}>
        <text x={2} y={y(max) + 4} className="axis">{max}</text>
        <text x={2} y={y(min) + 4} className="axis">{min}</text>
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} />
        {data.map((p) => <circle key={p.d + p.v} cx={x(p.d)} cy={y(p.v)} r={3} fill="var(--accent)" />)}
        <text x={P} y={H - 4} className="axis">{fmtDate(data[0].d)}</text>
        <text x={W - P} y={H - 4} className="axis" textAnchor="end">{fmtDate(data[data.length - 1].d)}</text>
      </svg>
    </div>
  );
}

// ---------- Fragen an die KI ----------

function Ask({ horse }: { horse: Horse }) {
  const msgs = useData(() => must<AiMessage[]>(sb.from("ai_messages").select("*").eq("horse_id", horse.id).order("created_at")), [horse.id]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<"chat" | "analyse">("chat");
  const end = useRef<HTMLDivElement>(null);
  const chat = useMemo(() => (msgs.data ?? []).filter((m) => m.kind === "chat"), [msgs.data]);
  const analyses = useMemo(() => (msgs.data ?? []).filter((m) => m.kind === "analyse").reverse(), [msgs.data]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [chat.length, busy]);

  async function ask(question: string) {
    if (!question.trim()) return;
    setBusy("Claude denkt nach …"); setErr(null); setQ("");
    try { await ai({ action: "chat", horse_id: horse.id, question }); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setQ(question); }
    setBusy(null); refreshAll();
  }
  async function analyse() {
    setBusy("Musteranalyse läuft, das dauert etwa eine Minute …"); setErr(null);
    try { await ai({ action: "analyse", horse_id: horse.id }); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(null); refreshAll();
  }

  async function clearChat() {
    if (!confirm(`Fragen-Verlauf zu ${horse.name} löschen? Das lässt sich nicht rückgängig machen.`)) return;
    setErr(null);
    try { await must(sb.from("ai_messages").delete().eq("horse_id", horse.id).eq("kind", "chat")); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    refreshAll();
  }

  const examples = [
    "Wann war die letzte Impfung?",
    `Wie oft hatte ${horse.name} dieses Jahr Probleme mit den Hufen?`,
    `Was haben wir ${new Date().getFullYear()} für Tierarzt und Hufpflege ausgegeben?`,
  ];

  return (
    <>
      <div className="note small">Die Antworten sind eine Gedächtnisstütze und kein Ersatz für den Tierarzt. Bei akuten Anzeichen sofort den Tierarzt anrufen.</div>
      <Segmented value={view} onChange={setView} options={[{ value: "chat", label: "Fragen" }, { value: "analyse", label: "Musteranalyse" }]} />
      {view === "chat" ? (
        <>
          <div className="chat">
            {chat.length === 0 && (
              <div className="chips">{examples.map((e) => <button key={e} className="chip" onClick={() => ask(e)}>{e}</button>)}</div>
            )}
            {chat.map((m) => <div key={m.id} className={`bubble ${m.role}`}>{m.content}</div>)}
            <Busy on={!!busy}>{busy}</Busy>
            <div ref={end} />
          </div>
          <ErrorBox error={err ?? msgs.error} />
          <form className="ask" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Frage zu ${horse.name} …`} disabled={!!busy} />
            <button className="btn small" disabled={!!busy || !q.trim()}>Senden</button>
          </form>
          {chat.length > 0 && <button type="button" className="link" disabled={!!busy} onClick={clearChat}>Verlauf löschen</button>}
        </>
      ) : (
        <>
          <p className="muted small">Claude sucht in Tierarzt-, Huf-, Gewichts- und Trainingseinträgen nach wiederkehrenden Beschwerden, Häufungen nach Jahreszeit und überfälligen Terminen.</p>
          <button className="btn" disabled={!!busy} onClick={analyse}>Neue Musteranalyse erstellen</button>
          <Busy on={!!busy}>{busy}</Busy>
          <ErrorBox error={err} />
          {analyses.length === 0 && !busy && <Empty>Noch keine Analyse erstellt.</Empty>}
          {analyses.map((a) => (
            <div key={a.id} className="card analysis">
              <div className="muted small">{new Date(a.created_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}</div>
              <SimpleMd text={a.content} />
            </div>
          ))}
        </>
      )}
    </>
  );
}

/** Minimaler Renderer für "## Überschrift" und "- Liste" ohne HTML-Injection. */
function SimpleMd({ text }: { text: string }) {
  const blocks: ReactElement[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{strip(l)}</li>)}</ul>); list = []; } };
  const strip = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1");
  for (const line of text.split("\n")) {
    if (/^\s*[-*]\s+/.test(line)) { list.push(line.replace(/^\s*[-*]\s+/, "")); continue; }
    if (/^\s*\d+\.\s+/.test(line)) { list.push(line.replace(/^\s*\d+\.\s+/, "")); continue; }
    flush();
    if (line.startsWith("#")) blocks.push(<h3 key={blocks.length}>{strip(line.replace(/^#+\s*/, ""))}</h3>);
    else if (line.trim()) blocks.push(<p key={blocks.length}>{strip(line)}</p>);
  }
  flush();
  return <>{blocks}</>;
}
