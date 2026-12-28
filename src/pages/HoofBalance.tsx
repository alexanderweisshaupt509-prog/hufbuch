import { useState } from "react";
import { fmtDate, Horse, Media, must, refreshAll, sb, useData } from "../lib/supabase";
import { Balance, BalanceView, fmtValue, Marks, measure, Value } from "../lib/balance";
import { Empty, ErrorBox } from "../components/ui";
import BalanceMarker from "../components/BalanceMarker";
import { HOOF_NAMES, HoofKey } from "./HoofCheck";

type Row = { id: string; hoof: HoofKey; date: string; created_at: string; answers: { balance?: Balance } | null };
const VIEW_LABEL: Record<BalanceView, string> = { seitlich: "Seitlich", vorne: "Von vorne" };
const VIEWS = Object.keys(VIEW_LABEL) as BalanceView[];
export const isBalanceView = (v: string | null): v is BalanceView => v === "seitlich" || v === "vorne";

/** Messpunkte liegen bei den Angaben des Huf-Checks. Vorher frisch lesen, damit nichts anderes überschrieben wird. */
export async function saveMarks(checkId: string, view: BalanceView, marks: Marks) {
  const { answers } = await must<{ answers: Row["answers"] }>(sb.from("hoof_checks").select("answers").eq("id", checkId).single());
  await must(sb.from("hoof_checks").update({ answers: { ...answers, balance: { ...answers?.balance, [view]: marks } } }).eq("id", checkId).select("id").single());
  refreshAll();
}

const NOTE = "Als Hinweis gilt erst eine Abweichung über 5° oder 10 %, denn so ungenau kann das Messen am Foto sein. Schräg aufgenommene Fotos verfälschen die Werte. Das ist keine Diagnose; ob etwas korrigiert werden soll, entscheidet der Hufschmied.";

export function BalanceValues({ values }: { values: Value[] }) {
  return (
    <ul className="bal">
      {values.map((v) => (
        <li key={v.id}>
          <div className="goal-head">
            <strong>{v.name}</strong>
            <span>{v.hint !== undefined && <span className={`badge ${v.hint ? "est-moeglich" : "est-unwahrscheinlich"}`}>{v.hint ? "ansprechen" : "im Rahmen"}</span>} <strong className="bal-num">{fmtValue(v)}</strong></span>
          </div>
          <div className="small muted">{v.text}</div>
        </li>
      ))}
    </ul>
  );
}

/** Karte im Ergebnis eines Huf-Checks */
export function BalanceCard({ check, media, title = "Hufbalance", brief }: { check: Row; media: Media[]; title?: string; brief?: boolean }) {
  const [edit, setEdit] = useState<Media | null>(null);
  const photos = VIEWS.map((v) => media.find((m) => m.caption === v)).filter((m): m is Media => !!m);
  const balance = check.answers?.balance;
  const values = measure(balance, check.hoof);
  if (!photos.length && !values.length) return null;
  return (
    <div className="card">
      <h3>{title}</h3>
      {values.length ? !brief && <BalanceValues values={values} /> : <p className="small">Markiere fünf Punkte auf dem Foto, dann berechnet die App die Winkel.</p>}
      <div className="btn-row bal-actions">
        {photos.map((m) => {
          const v = m.caption as BalanceView;
          return <button key={m.id} className="btn small secondary" onClick={() => setEdit(m)}>📐 {VIEW_LABEL[v]} {balance?.[v] ? "anpassen" : "ausmessen"}</button>;
        })}
      </div>
      {values.length > 0 && !brief && <p className="hint">{NOTE}</p>}
      {edit && isBalanceView(edit.caption) && (
        <BalanceMarker key={edit.id} view={edit.caption} hoof={check.hoof} title={`${HOOF_NAMES[check.hoof]} · ${VIEW_LABEL[edit.caption]}`} path={edit.path}
          initial={balance?.[edit.caption]} onClose={() => setEdit(null)}
          onSave={async (m) => { await saveMarks(check.id, edit.caption as BalanceView, m); setEdit(null); }} />
      )}
    </div>
  );
}

/** Bereich „Balance“: Verlauf je Huf und Vergleich der Hufpaare */
export default function HoofBalance({ horse }: { horse: Horse }) {
  const data = useData(async () => {
    const [checks, media] = await Promise.all([
      must<Row[]>(sb.from("hoof_checks").select("id, hoof, date, created_at, answers").eq("horse_id", horse.id).order("created_at", { ascending: false })),
      must<Media[]>(sb.from("media").select("*").eq("horse_id", horse.id).eq("ref_type", "hoof_check").in("caption", VIEWS)),
    ]);
    return { checks, media };
  }, [horse.id]);
  const [picked, setPicked] = useState<HoofKey | null>(null);
  const checks = data.data?.checks ?? [], media = data.data?.media ?? [];
  const withPhotos = checks.filter((c) => media.some((m) => m.ref_id === c.id) || c.answers?.balance);
  const hoof = picked ?? withPhotos[0]?.hoof ?? "vl";
  const mine = withPhotos.filter((c) => c.hoof === hoof);
  const measured = mine.map((c) => ({ c, values: measure(c.answers?.balance, hoof) })).filter((x) => x.values.length);
  const angleOf = (k: HoofKey) => {
    for (const c of checks) {
      const v = c.hoof === k && measure(c.answers?.balance, k).find((x) => x.id === "hufwinkel");
      if (v) return { v, date: c.date };
    }
  };

  if (data.loading && !data.data) return <div className="busy"><div className="spinner" />Messwerte werden geladen …</div>;
  return (
    <>
      <p className="muted small">Misst Winkel und Höhen auf den Fotos „Seitlich“ und „Von vorne“ aus dem Huf-Check. Auch ältere Fotos lassen sich nachträglich ausmessen.</p>
      <ErrorBox error={data.error} />
      <h3>Hufwinkel im Paar</h3>
      {([["Vorne", "vl", "vr"], ["Hinten", "hl", "hr"]] as const).map(([name, l, r]) => {
        const a = angleOf(l), b = angleOf(r);
        const diff = a && b ? Math.abs(a.v.value - b.v.value) : null;
        return (
          <div key={name} className="card bal-pair">
            <div className="goal-head"><strong>{name}</strong><span>links <strong>{a ? fmtValue(a.v) : "–"}</strong> · rechts <strong>{b ? fmtValue(b.v) : "–"}</strong></span></div>
            <div className="small muted">
              {diff === null ? "Für den Vergleich beide Hufe seitlich ausmessen."
                : `${diff > 5 ? `${Math.round(diff)}° Unterschied. Sprich den Hufschmied darauf an.` : "Kein Unterschied über der Messgenauigkeit."}${a!.date !== b!.date ? ` Gemessen am ${fmtDate(a!.date)} und ${fmtDate(b!.date)}.` : ""}`}
            </div>
          </div>
        );
      })}

      <h3>Verlauf je Huf</h3>
      <div className="chips">
        {(Object.keys(HOOF_NAMES) as HoofKey[]).map((k) => <button key={k} className={`chip ${hoof === k ? "on" : ""}`} onClick={() => setPicked(k)}>{HOOF_NAMES[k]}</button>)}
      </div>
      {measured.length > 0 && <History measured={measured.slice(0, 8).map((m) => ({ date: m.c.date, id: m.c.id, values: m.values }))} />}
      {!mine.length && <Empty>Für diesen Huf gibt es noch kein Foto „Seitlich“ oder „Von vorne“. Starte einen Huf-Check und nimm sie dort auf.</Empty>}
      {mine.map((c) => (
        <BalanceCard key={c.id} check={c} media={media.filter((m) => m.ref_id === c.id)} title={`Huf-Check vom ${fmtDate(c.date)}`} brief={c.id !== measured[0]?.c.id} />
      ))}
    </>
  );
}

function History({ measured }: { measured: { id: string; date: string; values: Value[] }[] }) {
  const names = new Map(measured.flatMap((m) => m.values).map((v) => [v.id, v]));
  const order = ["hufwinkel", "zehenachse", "trachten", "hoehe", "kronrand", "seiten", "mittelachse"].filter((id) => names.has(id));
  return (
    <div className="card bal-scroll">
      <table className="bal-table">
        <thead><tr><th>Wert</th>{measured.map((m) => <th key={m.id}>{new Date(m.date + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" })}</th>)}</tr></thead>
        <tbody>
          {order.map((id) => (
            <tr key={id}>
              <th>{names.get(id)!.name}</th>
              {measured.map((m, i) => {
                const v = m.values.find((x) => x.id === id);
                const before = measured.slice(i + 1).flatMap((x) => x.values.filter((y) => y.id === id))[0];
                const changed = v && before && Math.abs(v.value - before.value) > v.tolerance;
                return <td key={m.id} className={changed ? "changed" : ""}>{v ? fmtValue(v) : "–"}{changed && <span aria-label="deutlich verändert"> {v.value > before.value ? "▲" : "▼"}</span>}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">▲▼ Änderung gegenüber der Messung davor, die größer ist als die Messgenauigkeit (5° oder 10 %). Nach einer Hufbearbeitung ist das normal.</p>
    </div>
  );
}
