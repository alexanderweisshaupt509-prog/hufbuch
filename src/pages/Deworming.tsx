import { useState } from "react";
import { daysUntil, fmtDate, fmtEur, HealthRecord, Horse, must, refreshAll, sb, today, useData } from "../lib/supabase";
import { addMonths, dewormingMonths, nextDeworming } from "../lib/deworming";
import { saveEntry } from "../lib/offline";
import { Empty, ErrorBox, Field, Sheet } from "../components/ui";

const AGENTS = ["Ivermectin", "Ivermectin + Praziquantel", "Moxidectin", "Moxidectin + Praziquantel", "Pyrantel", "Fenbendazol", "Praziquantel"];

export default function Deworming({ horse, horses }: { horse: Horse; horses: Horse[] }) {
  const list = useData(() => must<HealthRecord[]>(sb.from("health_records").select("*").eq("type", "wurmkur").order("date", { ascending: false })), []);
  const [edit, setEdit] = useState<HealthRecord | "new" | null>(null);
  const horseOf = (r: HealthRecord) => horses.find((h) => h.id === r.horse_id);
  return (
    <>
      <button className="btn secondary" onClick={() => setEdit("new")}>＋ Wurmkur</button>
      <ErrorBox error={list.error} />
      {list.data && (
        <div className="card">
          <h3>Nächste Wurmkur</h3>
          {horses.map((h) => {
            const last = list.data!.find((r) => r.horse_id === h.id);
            const next = last && nextDeworming(h, last);
            const days = next ? daysUntil(next) : 0;
            return (
              <div key={h.id} className="due-row">
                <span>
                  <strong>{h.name}</strong>
                  <div className="muted small">{last ? `Letzte: ${fmtDate(last.date)}` : "Noch keine eingetragen"}</div>
                </span>
                {next && (
                  <span className={days < 0 ? "overdue" : days <= 14 ? "soon" : "muted"} style={{ textAlign: "right" }}>
                    {fmtDate(next)}
                    <div className="small">{days < 0 ? `${-days} ${days === -1 ? "Tag" : "Tage"} überfällig` : days === 0 ? "heute" : `in ${days} ${days === 1 ? "Tag" : "Tagen"}`}</div>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {list.data?.length === 0 && <Empty>Noch keine Wurmkur eingetragen.</Empty>}
      {list.data?.map((r) => {
        const h = horseOf(r);
        if (!h) return null;
        return (
          <div key={r.id} className="card tap" onClick={() => setEdit(r)}>
            <div className="goal-head">
              <strong>{fmtDate(r.date)} · {h.name}</strong>
              {r.cost_eur != null && <span className="muted">{fmtEur(r.cost_eur)}</span>}
            </div>
            {!!r.medications?.length && <div>{r.medications.map((m) => [m.name, m.dosis].filter(Boolean).join(" · ")).join("; ")}</div>}
            {r.treatment && <div className="small">Wirkstoff: {r.treatment}</div>}
            <div className="muted small">Nächste: {fmtDate(nextDeworming(h, r))}</div>
            {r.notes && <p className="small">{r.notes}</p>}
          </div>
        );
      })}
      <div className="card">
        <h3>Wie oft entwurmen?</h3>
        <p className="muted small">
          Richtwerte nach der Parasiten-Empfehlung von ESCCAP: Pferde ab 5 Jahren zweimal im Jahr, 1–2 Monate nach dem Weideaustrieb
          und bei der Aufstallung im November/Dezember. Fohlen und Jungpferde etwa alle 3 Monate. Dazwischen zeigt eine Kotprobe,
          zum Beispiel im Februar/März, ob eine weitere Behandlung nötig ist. Den genauen Plan und den Wirkstoff legt der Tierarzt fest.
        </p>
        <a className="link small" href="https://esccap.de/selektive-oder-strategische-entwurmung-pferd" target="_blank" rel="noreferrer">Mehr bei ESCCAP</a>
      </div>
      {edit && <DewormingForm horse={edit === "new" ? horse : horseOf(edit)!} horses={horses} record={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function DewormingForm({ horse, horses, record, onClose }: { horse: Horse; horses: Horse[]; record?: HealthRecord; onClose: () => void }) {
  const med = record?.medications?.[0];
  const suggest = (h: Horse, date: string) => addMonths(date, dewormingMonths(h, date));
  const [ids, setIds] = useState<string[]>([horse.id]);
  const [f, setF] = useState({
    date: record?.date ?? today(), product: med?.name ?? "", dose: med?.dosis ?? "", agent: record?.treatment ?? "",
    cost: record?.cost_eur?.toString().replace(".", ",") ?? "",
    // Entspricht der Termin dem Richtwert, bleibt das Feld leer, damit er bei geändertem Datum mitwandert.
    next_date: record?.next_date && record.next_date !== suggest(horse, record.date) ? record.next_date : "",
    notes: record?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const chosen = horses.filter((h) => ids.includes(h.id));

  async function save() {
    const cost = f.cost.trim() ? Number(f.cost.replace(",", ".")) : null;
    if (!f.date) { setErr("Bitte ein Datum angeben."); return; }
    if (!chosen.length) { setErr("Bitte mindestens ein Pferd auswählen."); return; }
    if (cost != null && isNaN(cost)) { setErr("Die Kosten sind nicht lesbar (bitte nur Ziffern, Komma erlaubt)."); return; }
    if (f.next_date && f.next_date <= f.date) { setErr("Die nächste Wurmkur muss nach dem Datum der Gabe liegen."); return; }
    if (f.dose.trim() && !f.product.trim()) { setErr("Bitte zur Dosis auch das Präparat angeben."); return; }
    setBusy(true); setErr(null);
    try {
      const rest = record?.medications?.slice(1) ?? [];
      const medications = f.product.trim() ? [{ ...med, name: f.product.trim(), dosis: f.dose.trim() || null }, ...rest] : rest;
      await saveEntry({
        label: "Wurmkur", horseId: chosen[0].id, photos: [],
        ops: chosen.map((h) => ({
          table: "health_records", op: record ? "update" as const : "insert" as const,
          row: {
            id: record?.id ?? crypto.randomUUID(), horse_id: h.id, date: f.date, type: "wurmkur", medications,
            treatment: f.agent.trim() || null, cost_eur: cost, next_date: f.next_date || suggest(h, f.date), notes: f.notes.trim() || null,
          },
        })),
        preview: { date: f.date + "T12:00:00", text: chosen.map((h) => h.name).join(", ") },
      });
      refreshAll(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  async function del() {
    if (!record || !confirm("Eintrag löschen?")) return;
    try {
      await must(sb.from("health_records").delete().eq("id", record.id));
      refreshAll(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <Sheet title={record ? `Wurmkur · ${horse.name}` : "Neue Wurmkur"} onClose={onClose} footer={<button className="btn" disabled={busy} onClick={save}>{busy ? "Speichert …" : "Speichern"}</button>}>
      {!record && horses.length > 1 && (
        <>
          <h3>Für welche Pferde?</h3>
          <div className="chips">
            {horses.map((h) => (
              <button key={h.id} className={`chip ${ids.includes(h.id) ? "on" : ""}`} aria-pressed={ids.includes(h.id)} onClick={() => setIds(ids.includes(h.id) ? ids.filter((x) => x !== h.id) : [...ids, h.id])}>{h.name}</button>
            ))}
          </div>
        </>
      )}
      <Field label="Gegeben am"><input type="date" value={f.date} onChange={set("date")} /></Field>
      <div className="row2">
        <Field label="Präparat"><input value={f.product} onChange={set("product")} /></Field>
        <Field label="Dosis"><input value={f.dose} onChange={set("dose")} placeholder="z. B. 1 Injektor" /></Field>
      </div>
      <Field label="Wirkstoff" hint="Steht auf der Packung">
        <input list="wurmkur-wirkstoffe" value={f.agent} onChange={set("agent")} />
        <datalist id="wurmkur-wirkstoffe">{AGENTS.map((x) => <option key={x} value={x} />)}</datalist>
      </Field>
      <Field label="Nächste Wurmkur" hint={f.date && chosen.length ? `Leer = Richtwert: ${chosen.map((h) => `${chosen.length > 1 ? h.name + " " : ""}${fmtDate(suggest(h, f.date))}`).join(", ")}` : undefined}>
        <input type="date" value={f.next_date} onChange={set("next_date")} />
      </Field>
      <Field label={chosen.length > 1 ? "Kosten je Pferd (€)" : "Kosten (€)"}><input inputMode="decimal" value={f.cost} onChange={set("cost")} /></Field>
      <Field label="Notizen" hint="z. B. Ergebnis der Kotprobe"><textarea rows={3} value={f.notes} onChange={set("notes")} /></Field>
      <ErrorBox error={err} />
      {record && <button className="link danger" onClick={del}>Eintrag löschen</button>}
    </Sheet>
  );
}
