import { useEffect, useMemo, useRef, useState } from "react";
import { ai, fmtDate, fmtEur, FeedPurchase, HealthRecord, HoofCare, Horse, must, refreshAll, sb, today, uploadFile, useData, useSignedUrl } from "../lib/supabase";
import { Busy, Empty, ErrorBox, Field, FilePick, PendingPhotos, Sheet } from "../components/ui";
import { queuePhotos, saveEntry } from "../lib/offline";

export const ITEMS: Record<FeedPurchase["item"], { label: string; icon: string; units: string[] }> = {
  heu: { label: "Heu", icon: "🌾", units: ["Rundballen", "Quaderballen", "Kleinballen", "kg"] },
  stroh: { label: "Stroh", icon: "🟨", units: ["Rundballen", "Quaderballen", "Kleinballen", "kg"] },
  pellets: { label: "Pellets", icon: "🟫", units: ["Sack", "Palette", "kg"] },
  heulage: { label: "Heulage", icon: "🫙", units: ["Ballen", "kg"] },
  kraftfutter: { label: "Kraftfutter", icon: "🥣", units: ["Sack", "kg"] },
  sonstiges: { label: "Sonstiges", icon: "📦", units: ["Stück", "Sack", "kg"] },
};
const ITEM_KEYS = Object.keys(ITEMS) as FeedPurchase["item"][];
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

const num = (s: string) => (s.trim() === "" ? null : Number(s.trim().replace(",", ".")));
/** Zahl fürs Eingabefeld: Komma als Dezimaltrenner, ohne Tausenderpunkte (damit sie sich wieder einlesen lässt). */
const fmtNum = (n: number | null | undefined) => (n == null ? "" : Number(n).toLocaleString("de-DE", { maximumFractionDigits: 2, useGrouping: false }));
const fmtPrice = (n: number | null | undefined) => (n == null ? "" : Number(n).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }));
const itemName = (p: FeedPurchase) => (p.item === "sonstiges" && p.label ? p.label : ITEMS[p.item]?.label ?? p.item);

export default function Expenses({ horses }: { horses: Horse[] }) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [edit, setEdit] = useState<FeedPurchase | "new" | null>(null);
  const [voice, setVoice] = useState(false);
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);

  const data = useData(async () => {
    const from = `${year}-01-01`, to = `${year}-12-31`;
    const [feed, health, hoof, first] = await Promise.all([
      must<FeedPurchase[]>(sb.from("feed_purchases").select("*").gte("date", from).lte("date", to).order("date", { ascending: false }).order("created_at", { ascending: false })),
      must<Pick<HealthRecord, "date" | "cost_eur">[]>(sb.from("health_records").select("date, cost_eur").gte("date", from).lte("date", to)),
      must<Pick<HoofCare, "date" | "cost_eur">[]>(sb.from("hoof_care").select("date, cost_eur").gte("date", from).lte("date", to)),
      must<{ date: string }[]>(sb.from("feed_purchases").select("date").order("date").limit(1)),
    ]);
    return { feed, health, hoof, firstYear: first[0] ? Number(first[0].date.slice(0, 4)) : thisYear };
  }, [year]);

  const stats = useMemo(() => {
    const feed = data.data?.feed ?? [];
    const months = Array(12).fill(0) as number[];
    const byItem = new Map<string, { total: number; qty: Map<string, number>; n: number }>();
    for (const p of feed) {
      const t = Number(p.total_eur) || 0;
      months[Number(p.date.slice(5, 7)) - 1] += t;
      const key = itemName(p);
      const e = byItem.get(key) ?? { total: 0, qty: new Map(), n: 0 };
      e.total += t; e.n++;
      if (p.quantity != null && p.unit) e.qty.set(p.unit, (e.qty.get(p.unit) ?? 0) + Number(p.quantity));
      byItem.set(key, e);
    }
    const feedTotal = months.reduce((a, b) => a + b, 0);
    const vet = (data.data?.health ?? []).reduce((s, x) => s + (Number(x.cost_eur) || 0), 0);
    const hoof = (data.data?.hoof ?? []).reduce((s, x) => s + (Number(x.cost_eur) || 0), 0);
    const elapsed = year === thisYear ? new Date().getMonth() + 1 : 12;
    return {
      months, feedTotal, vet, hoof, total: feedTotal + vet + hoof, perMonth: feedTotal / elapsed,
      items: [...byItem.entries()].sort((a, b) => b[1].total - a[1].total),
    };
  }, [data.data, year, thisYear]);

  const years = useMemo(() => {
    const first = Math.min(data.data?.firstYear ?? thisYear, thisYear);
    return Array.from({ length: thisYear - first + 1 }, (_, i) => thisYear - i);
  }, [data.data?.firstYear, thisYear]);
  const max = Math.max(...stats.months, 1);
  const horseName = (id: string | null) => horses.find((h) => h.id === id)?.name;

  // Liste nach Monat gruppieren
  const groups = useMemo(() => {
    const g: { month: string; items: FeedPurchase[]; sum: number }[] = [];
    for (const p of data.data?.feed ?? []) {
      const m = p.date.slice(0, 7);
      let last = g[g.length - 1];
      if (!last || last.month !== m) { last = { month: m, items: [], sum: 0 }; g.push(last); }
      last.items.push(p); last.sum += Number(p.total_eur) || 0;
    }
    return g;
  }, [data.data]);

  return (
    <>
      <div className="page-head">
        <h1>Ausgaben</h1>
        {years.length > 1 && (
          <select className="year-pick" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Jahr">
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        )}
      </div>
      <div className="actions">
        <button className="btn big" onClick={() => setVoice(true)}>🎤 Ansagen</button>
        <button className="btn big secondary" onClick={() => { setPrefill(null); setEdit("new"); }}>＋ Eintippen</button>
      </div>
      <ErrorBox error={data.error} />

      <div className="card">
        <h3>Futter &amp; Einstreu {year}</h3>
        <div className="big-num">{fmtEur(stats.feedTotal)}</div>
        <div className="muted small">Ø {fmtEur(stats.perMonth)} pro Monat</div>
        <div className="bars months">
          {stats.months.map((v, i) => (
            <div key={i} className="bar-col" title={fmtEur(v)}>
              <span className="bar-val">{v ? Math.round(v) : ""}</span>
              <div className="bar" style={{ height: `${(v / max) * 100}%` }} />
              <span className="bar-label">{MONTHS[i]}</span>
            </div>
          ))}
        </div>
      </div>

      {stats.items.length > 0 && (
        <div className="card">
          <h3>Nach Art</h3>
          {stats.items.map(([name, e]) => {
            const units = [...e.qty.entries()];
            const avg = units.length === 1 && units[0][1] > 0 ? e.total / units[0][1] : null;
            return (
              <div key={name} className="due-row">
                <span>
                  {name}
                  <span className="muted small"> · {units.length ? units.map(([u, q]) => `${fmtNum(q)} ${u}`).join(", ") : `${e.n}× gekauft`}</span>
                  {avg != null && <><br /><span className="muted small">Ø {fmtEur(avg)} je {units[0][0]}</span></>}
                </span>
                <strong>{fmtEur(e.total)}</strong>
              </div>
            );
          })}
        </div>
      )}

      <div className="card">
        <h3>Alle Ausgaben {year}</h3>
        <div className="due-row"><span>Futter &amp; Einstreu</span><span>{fmtEur(stats.feedTotal)}</span></div>
        <div className="due-row"><span>Tierarzt</span><span>{fmtEur(stats.vet)}</span></div>
        <div className="due-row"><span>Hufpflege</span><span>{fmtEur(stats.hoof)}</span></div>
        <div className="due-row total-row"><strong>Gesamt</strong><strong>{fmtEur(stats.total)}</strong></div>
        <div className="muted small">Tierarzt und Hufpflege kommen aus dem Bereich Gesundheit.</div>
      </div>

      {data.data && data.data.feed.length === 0 && (
        <Empty>Noch keine Käufe in {year}. Trage Heu, Stroh oder Pellets mit Preis ein, dann siehst du hier, was im Monat und im Jahr zusammenkommt.</Empty>
      )}
      {groups.map((g) => (
        <div key={g.month}>
          <div className="month-head">
            <span>{new Date(g.month + "-15").toLocaleDateString("de-DE", { month: "long", year: "numeric" })}</span>
            <span>{fmtEur(g.sum)}</span>
          </div>
          {g.items.map((p) => (
            <div key={p.id} className="card tap purchase" onClick={() => setEdit(p)}>
              <span className="purchase-icon" aria-hidden>{ITEMS[p.item]?.icon ?? "📦"}</span>
              <div className="purchase-main">
                <div className="goal-head">
                  <strong>{itemName(p)}{p.quantity != null ? ` · ${fmtNum(p.quantity)} ${p.unit ?? ""}` : ""}</strong>
                  <strong>{fmtEur(p.total_eur)}</strong>
                </div>
                <div className="muted small">
                  {[fmtDate(p.date), p.supplier, p.unit_price_eur != null && p.unit ? `${fmtEur(p.unit_price_eur)} je ${p.unit}` : null, horseName(p.horse_id)].filter(Boolean).join(" · ")}
                </div>
                {p.notes && <div className="small">{p.notes}</div>}
                {p.receipt_path && <button className="link small" onClick={(e) => { e.stopPropagation(); setReceipt(p.receipt_path); }}>🧾 Beleg ansehen</button>}
              </div>
            </div>
          ))}
        </div>
      ))}

      {voice && <VoiceSheet onClose={() => setVoice(false)} onResult={(p) => { setVoice(false); setPrefill(p); setEdit("new"); }} />}
      {edit && <PurchaseForm horses={horses} record={edit === "new" ? undefined : edit} prefill={edit === "new" ? prefill ?? undefined : undefined} onClose={() => { setEdit(null); setPrefill(null); }} onSaved={(d) => setYear(Number(d.slice(0, 4)))} />}
      {receipt && <ReceiptView path={receipt} onClose={() => setReceipt(null)} />}
    </>
  );
}

function ReceiptView({ path, onClose }: { path: string; onClose: () => void }) {
  const url = useSignedUrl(path);
  if (path.endsWith(".pdf")) {
    return (
      <Sheet title="Beleg" onClose={onClose}>
        {url ? <a className="btn secondary" href={url} target="_blank" rel="noreferrer">PDF öffnen</a> : <p className="muted">Lädt …</p>}
      </Sheet>
    );
  }
  return (
    <div className="lightbox" onClick={onClose}>
      {url && <img src={url} alt="Beleg" />}
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span>Beleg</span>
        <button className="link" onClick={onClose}>Schließen</button>
      </div>
    </div>
  );
}

type Prefill = {
  item: FeedPurchase["item"]; label: string | null; date: string | null; quantity: number | null; unit: string | null;
  unit_price_eur: number | null; total_eur: number | null; supplier: string | null; notes: string | null; unklar: string | null;
  text: string;
};

// Web Speech API: in Safari als webkitSpeechRecognition. In der Home-Bildschirm-App nicht immer verfügbar,
// deshalb gibt es immer auch das Textfeld (Diktat über das Mikrofon der iPhone-Tastatur).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = any;
const SpeechRec: (new () => Rec) | undefined =
  typeof window !== "undefined" ? ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => Rec) | undefined : undefined;

function VoiceSheet({ onClose, onResult }: { onClose: () => void; onResult: (p: Prefill) => void }) {
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [canListen, setCanListen] = useState(!!SpeechRec);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const rec = useRef<Rec>(null);
  const base = useRef("");
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => rec.current?.abort?.(), []);

  function start() {
    if (!SpeechRec) return;
    setErr(null);
    try {
      const r = new SpeechRec();
      r.lang = "de-DE"; r.continuous = true; r.interimResults = true;
      base.current = text ? text.trimEnd() + " " : "";
      r.onresult = (e: Rec) => {
        let t = "";
        for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
        setText(base.current + t);
      };
      r.onerror = (e: Rec) => {
        setListening(false);
        if (e.error === "no-speech" || e.error === "aborted") return;
        setCanListen(false);
        setErr("Die Spracherkennung ist hier nicht verfügbar. Tippe ins Textfeld und nutze das Mikrofon auf der Tastatur.");
        area.current?.focus();
      };
      r.onend = () => setListening(false);
      r.start();
      rec.current = r; setListening(true);
    } catch {
      setCanListen(false); area.current?.focus();
    }
  }
  function stop() { rec.current?.stop(); setListening(false); }

  async function parse() {
    stop();
    setBusy(true); setErr(null);
    try {
      const { data: prev } = await sb.from("feed_purchases").select("supplier").not("supplier", "is", null).order("date", { ascending: false }).limit(100);
      const suppliers = [...new Set((prev ?? []).map((p: { supplier: string | null }) => p.supplier).filter(Boolean))];
      const r = await ai<Omit<Prefill, "text">>({ text, today: today(), suppliers }, "kauf");
      onResult({ ...r, text });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  return (
    <Sheet title="Kauf ansagen" onClose={onClose} footer={<button className="btn" disabled={busy || !text.trim()} onClick={parse}>{busy ? "Claude liest aus …" : "✨ Felder ausfüllen"}</button>}>
      <p className="muted small">Sag einfach, was du gekauft hast, zum Beispiel: „Heute 6 Rundballen Heu bei Hof Maier, 42 Euro pro Ballen, 1. Schnitt.“ Claude füllt danach alle Felder aus, du prüfst und speicherst.</p>
      {canListen && (
        <button className={`mic ${listening ? "on" : ""}`} onClick={listening ? stop : start} aria-label={listening ? "Aufnahme beenden" : "Aufnahme starten"}>
          <span className="mic-icon">🎤</span>
          <span>{listening ? "Ich höre zu … tippen zum Beenden" : "Tippen und sprechen"}</span>
        </button>
      )}
      <Field label={canListen ? "Erkannter Text (kannst du korrigieren)" : "Text"} hint={canListen ? undefined : "Tippe ins Feld und dann auf das Mikrofon unten rechts auf der Tastatur."}>
        <textarea ref={area} rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus={!canListen} placeholder="z. B. 10 Sack Pellets bei Raiffeisen für 8,90 das Stück" />
      </Field>
      <Busy on={busy}>Claude liest die Angaben aus …</Busy>
      <ErrorBox error={err} />
    </Sheet>
  );
}

function PurchaseForm({ horses, record, prefill, onClose, onSaved }: { horses: Horse[]; record?: FeedPurchase; prefill?: Prefill; onClose: () => void; onSaved: (date: string) => void }) {
  const last = useData(() => must<FeedPurchase[]>(sb.from("feed_purchases").select("*").order("date", { ascending: false }).limit(50)), []);
  const src = record ?? prefill;
  const [item, setItem] = useState<FeedPurchase["item"]>(src?.item ?? "heu");
  const [f, setF] = useState({
    date: src?.date ?? today(), label: src?.label ?? "",
    quantity: fmtNum(src?.quantity), unit: src?.unit ?? ITEMS[src?.item ?? "heu"].units[0],
    unit_price: fmtPrice(src?.unit_price_eur), total: fmtPrice(src?.total_eur),
    supplier: src?.supplier ?? "", horse_id: record?.horse_id ?? "", notes: src?.notes ?? "",
  });
  // Gesamtpreis wird aus Menge × Einzelpreis berechnet, bis er von Hand geändert wird.
  const [totalManual, setTotalManual] = useState(!!src && src.unit_price_eur == null && src.total_eur != null);
  const [photo, setPhoto] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const calc = (q: string, u: string) => {
    const a = num(q), b = num(u);
    return a != null && b != null && !isNaN(a) && !isNaN(b) ? fmtPrice(Math.round(a * b * 100) / 100) : "";
  };
  const upd = (patch: Partial<typeof f>) => {
    const n = { ...f, ...patch };
    if (!totalManual && ("quantity" in patch || "unit_price" in patch)) n.total = calc(n.quantity, n.unit_price);
    setF(n);
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => upd({ [k]: e.target.value });

  function pickItem(v: FeedPurchase["item"]) {
    setItem(v);
    // letzten Kauf dieser Art als Vorlage nehmen (Händler, Einheit, Preis)
    const prev = !record && !prefill && (last.data ?? []).find((p) => p.item === v);
    if (prev) {
      const n = { ...f, unit: prev.unit ?? ITEMS[v].units[0], supplier: prev.supplier ?? f.supplier, unit_price: fmtPrice(prev.unit_price_eur) };
      if (!totalManual) n.total = calc(n.quantity, n.unit_price);
      setF(n);
    } else if (!ITEMS[v].units.includes(f.unit)) setF({ ...f, unit: ITEMS[v].units[0] });
  }

  const suppliers = useMemo(() => [...new Set((last.data ?? []).map((p) => p.supplier).filter(Boolean) as string[])], [last.data]);
  const unitName = f.unit;

  async function save() {
    setErr(null);
    const total = num(f.total), quantity = num(f.quantity), unitPrice = num(f.unit_price);
    if (total == null || isNaN(total)) { setErr("Bitte einen Preis angeben (Gesamtpreis oder Menge und Einzelpreis)."); return; }
    if ((quantity != null && isNaN(quantity)) || (unitPrice != null && isNaN(unitPrice))) { setErr("Menge oder Preis ist keine Zahl."); return; }
    setBusy(true);
    try {
      const receipt = await queuePhotos(photo.slice(0, 1), "belege", null);
      const receipt_path = receipt[0]?.path ?? record?.receipt_path ?? null;
      const row = {
        date: f.date, item, label: item === "sonstiges" ? f.label || null : null,
        quantity, unit: quantity != null ? f.unit : null, unit_price_eur: unitPrice, total_eur: total,
        supplier: f.supplier.trim() || null, horse_id: f.horse_id || null, notes: f.notes.trim() || null, receipt_path,
      };
      const res = await saveEntry({
        label: `Kauf · ${ITEMS[item].label}`, horseId: f.horse_id || null, photos: receipt,
        ops: [{ table: "feed_purchases", op: record ? "update" : "insert", row: { id: record?.id ?? crypto.randomUUID(), ...row } }],
      });
      if (res.status === "gespeichert" && photo[0] && record?.receipt_path) await sb.storage.from("media").remove([record.receipt_path]);
      refreshAll(); onSaved(f.date); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  async function del() {
    if (!record || !confirm("Kauf löschen?")) return;
    await must(sb.from("feed_purchases").delete().eq("id", record.id));
    if (record.receipt_path) await sb.storage.from("media").remove([record.receipt_path]);
    refreshAll(); onClose();
  }

  return (
    <Sheet title={record ? "Kauf bearbeiten" : "Kauf erfassen"} onClose={onClose} footer={<button className="btn" disabled={busy} onClick={save}>{busy ? "Speichert …" : "Speichern"}</button>}>
      {prefill && (
        <div className="note small">
          ✨ Von Claude ausgefüllt aus: „{prefill.text}“. Bitte kurz prüfen.
          {prefill.unklar && <><br /><strong>Hinweis:</strong> {prefill.unklar}</>}
        </div>
      )}
      <h3>Was?</h3>
      <div className="chips">
        {ITEM_KEYS.map((k) => (
          <button key={k} className={`chip ${item === k ? "on" : ""}`} onClick={() => pickItem(k)}>{ITEMS[k].icon} {ITEMS[k].label}</button>
        ))}
      </div>
      {item === "sonstiges" && <Field label="Bezeichnung"><input value={f.label} onChange={set("label")} placeholder="z. B. Mineralfutter, Salzleckstein" /></Field>}
      <div className="row2">
        <Field label="Datum"><input type="date" value={f.date} onChange={set("date")} /></Field>
        <Field label="Händler / Landwirt">
          <input value={f.supplier} onChange={set("supplier")} list="suppliers" autoComplete="off" />
          <datalist id="suppliers">{suppliers.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
      </div>
      <div className="row2">
        <Field label="Menge"><input inputMode="decimal" value={f.quantity} onChange={set("quantity")} placeholder="z. B. 4" /></Field>
        <Field label="Einheit">
          <select value={f.unit} onChange={set("unit")}>
            {[...new Set([...ITEMS[item].units, f.unit])].map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </Field>
      </div>
      <div className="row2">
        <Field label={`Preis je ${unitName} (€)`}><input inputMode="decimal" value={f.unit_price} onChange={set("unit_price")} /></Field>
        <Field label="Gesamtpreis (€)" hint={totalManual ? undefined : "Wird aus Menge × Preis berechnet"}>
          <input inputMode="decimal" value={f.total} onChange={(e) => { setTotalManual(e.target.value !== ""); setF({ ...f, total: e.target.value }); }} />
        </Field>
      </div>
      {horses.length > 1 && (
        <Field label="Für">
          <select value={f.horse_id} onChange={set("horse_id")}>
            <option value="">Alle Tiere / Stall</option>
            {horses.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        </Field>
      )}
      <Field label="Notizen"><textarea rows={2} value={f.notes} onChange={set("notes")} placeholder="z. B. 1. Schnitt, Lieferung inkl." /></Field>
      {photo[0]?.type.startsWith("image/") && <PendingPhotos files={photo} onRemove={() => setPhoto([])} />}
      {photo[0] && !photo[0].type.startsWith("image/") && <div className="due-row"><span>🧾 {photo[0].name}</span><button className="link" onClick={() => setPhoto([])}>Entfernen</button></div>}
      {!photo.length && <FilePick label={record?.receipt_path ? "🧾 Beleg ersetzen" : "🧾 Beleg fotografieren (optional)"} accept="image/*,application/pdf" multiple={false} onFiles={(x) => setPhoto(x.slice(0, 1))} />}
      <ErrorBox error={err} />
      {record && <button className="link danger" onClick={del}>Kauf löschen</button>}
    </Sheet>
  );
}
