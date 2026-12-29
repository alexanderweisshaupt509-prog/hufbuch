import { Fragment, useMemo, useState } from "react";
import {
  ai, fmtDate, HoofCare, Horse, Media, must, refreshAll, removePhotos, sb, today, uploadFile, useData,
} from "../lib/supabase";
import { syncImmich } from "../lib/immich";
import { Busy, Empty, ErrorBox, Field, FilePick, Img, Lightbox, Segmented, Sheet, useAlive } from "../components/ui";
import GhostCamera from "../components/GhostCamera";
import ShareSheet from "../components/ShareSheet";
import HoofCompare from "./HoofCompare";
import HoofBalance, { BalanceCard, isBalanceView } from "./HoofBalance";
import BalanceMarker from "../components/BalanceMarker";
import { Balance, balanceText, Marks } from "../lib/balance";
import { DRINGLICHKEIT, HUFWISSEN, HufEintrag, KATEGORIEN, Kategorie } from "../../supabase/functions/ai/hufwissen";

// ---------- Typen ----------

export type HoofKey = "vl" | "vr" | "hl" | "hr";
type Ampel = "gruen" | "gelb" | "rot";
type View = "sohle" | "seitlich" | "vorne" | "ballen" | "pferd";

type Answers = {
  lahmheit: string; waerme: string; pulsation: string; haltung: string; mehrere_hufe: boolean;
  geruch: string; ausfluss: string; schutz: string; letzte_pflege: string; boden: string; notiz: string;
  /** Messpunkte der Hufbalance (lib/balance.ts) */
  balance?: Balance;
};
type HoofResult = {
  ampel: Ampel; ampel_ki?: Ampel; regel_hinweis?: string; titel: string; zusammenfassung: string;
  bildqualitaet: { ausreichend: boolean; hinweise: string[] };
  beobachtungen: { perspektive: string; befund: string; auffaellig: boolean }[];
  moegliche_ursachen: { id: string | null; name: string; einschaetzung: "unwahrscheinlich" | "moeglich" | "wahrscheinlich"; begruendung: string }[];
  vergleich: string | null; vergleich_mit?: { id: string; date: string } | null;
  empfehlung: string; ansprechpartner: "keiner" | "hufschmied" | "tierarzt" | "tierarzt_sofort";
  bis_dahin: string[]; fuer_den_termin: string[];
};
type HoofCheckRow = {
  id: string; horse_id: string; hoof: HoofKey; date: string; answers: Answers; result: HoofResult | null;
  ampel: Ampel | null; status: "neu" | "fertig" | "fehler"; created_at: string;
};

export const HOOF_NAMES: Record<HoofKey, string> = { vl: "Vorne links", vr: "Vorne rechts", hl: "Hinten links", hr: "Hinten rechts" };
const AMPEL: Record<Ampel, { label: string; text: string }> = {
  gruen: { label: "Grün", text: "Unauffällig" },
  gelb: { label: "Gelb", text: "Beobachten / Hufschmied fragen" },
  rot: { label: "Rot", text: "Tierarzt anrufen" },
};
const WHO: Record<HoofResult["ansprechpartner"], string> = {
  keiner: "Normale Hufpflege reicht",
  hufschmied: "Beim Hufschmied/Hufpfleger ansprechen",
  tierarzt: "Tierarzt anrufen",
  tierarzt_sofort: "Sofort Tierarzt anrufen",
};

// ---------- Fotoanleitung ----------

const VIEWS: { id: View; title: string; how: string; optional?: boolean }[] = [
  { id: "sohle", title: "Sohle", how: "Huf aufheben, auskratzen und abbürsten. Handy parallel zur Sohle, ganzer Huf von der Zehe bis zu den Ballen im Bild." },
  { id: "seitlich", title: "Seitlich", how: "Pferd steht gerade auf festem, ebenem Boden. Handy auf dem Boden, genau von der Außenseite, Kronrand und Fessel bis zum Fesselkopf mit im Bild." },
  { id: "vorne", title: "Von vorne", how: "Handy auf Bodenhöhe genau vor dem Huf. Kronrand und Fessel bis zum Fesselkopf mit aufs Bild." },
  { id: "ballen", title: "Ballen", how: "Von hinten auf Bodenhöhe, beide Ballen und die Fesselbeuge sichtbar." },
  { id: "pferd", title: "Haltung", how: "Nur bei Lahmheit oder Rehe-Verdacht: das ganze Pferd von der Seite, wie es gerade steht.", optional: true },
];

function ViewIcon({ view }: { view: View }) {
  const s = { fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 64 64" className="view-icon" aria-hidden>
      {view === "sohle" && <>
        <path {...s} d="M32 6c14 0 24 11 24 26 0 12-5 22-11 24h-6l-7-16-7 16h-6C13 54 8 44 8 32 8 17 18 6 32 6z" />
        <path {...s} d="M32 22l-7 18M32 22l7 18" />
      </>}
      {view === "seitlich" && <>
        <path {...s} d="M22 4l6 22" />
        <path {...s} d="M28 26l-14 30h38l-10-30z" />
        <path {...s} d="M8 58h50" strokeDasharray="3 4" />
      </>}
      {view === "vorne" && <>
        <path {...s} d="M26 4v20M38 4v20" />
        <path {...s} d="M22 24h20l8 32H14z" />
        <path {...s} d="M8 58h48" strokeDasharray="3 4" />
      </>}
      {view === "ballen" && <>
        <path {...s} d="M24 4v18M40 4v18" />
        <path {...s} d="M14 52c0-14 6-26 18-26s18 12 18 26" />
        <path {...s} d="M18 52c0-8 5-13 14-13s14 5 14 13M32 39v13" />
      </>}
      {view === "pferd" && <>
        <path {...s} d="M12 30c4-6 10-8 18-8h16l6-8 4 4-4 8v8l-4 4H22l-6 4" />
        <path {...s} d="M20 38l-4 18M26 38l2 18M42 38l-2 18M48 34l4 22" />
      </>}
    </svg>
  );
}

export function PhotoTips() {
  const [open, setOpen] = useState(() => !localStorage.getItem("hufcheck-tipps"));
  const toggle = () => { setOpen(!open); localStorage.setItem("hufcheck-tipps", "1"); };
  return (
    <div className="card">
      <button className="link tips-toggle" onClick={toggle}>{open ? "▾" : "▸"} So gelingen die Fotos</button>
      {open && (
        <ul className="tips">
          <li><strong>Sauber:</strong> Huf auskratzen und abbürsten, bei Matsch kurz abwaschen und abtrocknen.</li>
          <li><strong>Boden:</strong> fester, ebener Untergrund (Beton, Gummimatte), kein Gras oder Stroh. Pferd steht gerade auf allen vier Beinen.</li>
          <li><strong>Licht:</strong> helles Tageslicht ohne direkte Sonne, kein Gegenlicht aus dem Stalltor, kein eigener Schatten auf dem Huf.</li>
          <li><strong>Kamera:</strong> auf Hufhöhe, also tief runter, und genau gerade (nicht schräg von oben). Huf füllt das Bild fast aus, scharf stellen durch Tippen.</li>
          <li><strong>Größe:</strong> wenn möglich Hufkratzer oder Zollstock mit aufs Bild legen.</li>
          <li><strong>Immer gleich:</strong> dieselben Perspektiven, gleicher Abstand, gleicher Winkel. Die Kamera im Huf-Check blendet dafür das letzte Foto als Schablone ein.</li>
          <li><strong>Akut lahm?</strong> Pferd nicht extra auf harten Boden führen. Erst den Tierarzt rufen, Fotos sind dann zweitrangig.</li>
        </ul>
      )}
    </div>
  );
}

// ---------- Hauptbereich ----------

export default function HoofCheckPanel({ horse }: { horse: Horse }) {
  const [seg, setSeg] = useState<"checks" | "balance" | "vergleich" | "wissen">("checks");
  return (
    <>
      <Segmented value={seg} onChange={setSeg} options={[{ value: "checks", label: "Huf-Check" }, { value: "balance", label: "Balance" }, { value: "vergleich", label: "Vergleich" }, { value: "wissen", label: "Wissen" }]} />
      {seg === "checks" && <Checks horse={horse} />}
      {seg === "balance" && <HoofBalance horse={horse} />}
      {seg === "vergleich" && <HoofCompare horse={horse} />}
      {seg === "wissen" && <Hufwissen />}
    </>
  );
}

function useChecks(horseId: string) {
  return useData(() => must<HoofCheckRow[]>(sb.from("hoof_checks").select("*").eq("horse_id", horseId).order("created_at", { ascending: false })), [horseId]);
}

function Checks({ horse }: { horse: Horse }) {
  const list = useChecks(horse.id);
  const [filter, setFilter] = useState<HoofKey | "alle">("alle");
  const [newOpen, setNewOpen] = useState(false);
  const [open, setOpen] = useState<HoofCheckRow | null>(null);
  const rows = (list.data ?? []).filter((c) => filter === "alle" || c.hoof === filter);
  const latest = useMemo(() => {
    const m: Partial<Record<HoofKey, HoofCheckRow>> = {};
    for (const c of list.data ?? []) if (c.status === "fertig" && !m[c.hoof]) m[c.hoof] = c;
    return m;
  }, [list.data]);

  return (
    <>
      <div className="card">
        <p className="small">Fotografiere einen Huf aus festen Perspektiven und beantworte ein paar Fragen. Claude beschreibt, was zu sehen ist, vergleicht mit früheren Fotos und gibt eine Ampel. <strong>Das ist keine Diagnose.</strong></p>
        <button className="btn" onClick={() => setNewOpen(true)}>🔍 Neuen Huf-Check starten</button>
      </div>
      <div className="alert small">
        <strong>Sofort Tierarzt</strong> bei Sägebockstellung, pochender Pulsation, heißen Hufen, starker Lahmheit oder Nageltritt. Nicht erst den Huf-Check machen.
      </div>

      <h3>Letzter Stand je Huf</h3>
      <div className="hoof-grid">
        {(Object.keys(HOOF_NAMES) as HoofKey[]).map((k) => {
          const c = latest[k];
          return (
            <button key={k} className={`hoof-cell ${c?.ampel ?? "leer"}`} onClick={() => c ? setOpen(c) : setNewOpen(true)}>
              <strong>{HOOF_NAMES[k]}</strong>
              <span className="small">{c ? `${AMPEL[c.ampel!].label} · ${fmtDate(c.date)}` : "noch kein Check"}</span>
            </button>
          );
        })}
      </div>

      <h3>Verlauf</h3>
      <div className="chips">
        {(["alle", "vl", "vr", "hl", "hr"] as const).map((k) => (
          <button key={k} className={`chip ${filter === k ? "on" : ""}`} onClick={() => setFilter(k)}>{k === "alle" ? "Alle" : HOOF_NAMES[k]}</button>
        ))}
      </div>
      <ErrorBox error={list.error} />
      {rows.length === 0 && !list.loading && <Empty>Noch keine Huf-Checks.</Empty>}
      {rows.map((c) => (
        <div key={c.id} className="card tap" onClick={() => setOpen(c)}>
          <div className="goal-head">
            <strong><span className={`dot ${c.ampel ?? "leer"}`} /> {HOOF_NAMES[c.hoof]}</strong>
            <span className="muted small">{fmtDate(c.date)}</span>
          </div>
          <div className="small">{c.result?.titel ?? (c.status === "neu" ? "Noch nicht ausgewertet. Tippen zum Auswerten." : "Auswertung fehlgeschlagen")}</div>
        </div>
      ))}

      {newOpen && <NewCheck horse={horse} checks={list.data ?? []} onClose={() => setNewOpen(false)} onDone={(c) => { setNewOpen(false); setOpen(c); }} />}
      {open && <CheckResult horse={horse} check={(list.data ?? []).find((x) => x.id === open.id) ?? open} onClose={() => setOpen(null)} />}
    </>
  );
}

// ---------- Neuer Check ----------

export function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="chips">
        {options.map(([v, l]) => <button key={v} type="button" className={`chip ${value === v ? "on" : ""}`} onClick={() => onChange(value === v ? "" : v)}>{l}</button>)}
      </div>
    </div>
  );
}

function NewCheck({ horse, checks, onClose, onDone }: { horse: Horse; checks: HoofCheckRow[]; onClose: () => void; onDone: (c: HoofCheckRow) => void }) {
  const lastCare = useData(() => must<HoofCare[]>(sb.from("hoof_care").select("*").eq("horse_id", horse.id).order("date", { ascending: false }).limit(1)), [horse.id]);
  const alive = useAlive();
  const [step, setStep] = useState<1 | 2>(1);
  const [hoof, setHoof] = useState<HoofKey | null>(null);
  const [photos, setPhotos] = useState<Partial<Record<View, File>>>({});
  const [balance, setBalance] = useState<Balance>({});
  const [a, setA] = useState<Answers>({
    lahmheit: "", waerme: "", pulsation: "", haltung: "", mehrere_hufe: false, geruch: "", ausfluss: "",
    schutz: localStorage.getItem("hufcheck-schutz") ?? "", letzte_pflege: "", boden: "", notiz: "",
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof Answers>(k: K) => (v: Answers[K]) => setA({ ...a, [k]: v });
  const earlier = useMemo(() => checks.filter((c) => c.hoof === hoof).slice(0, 50), [checks, hoof]);
  const count = Object.keys(photos).length;
  const lastCareDate = a.letzte_pflege || lastCare.data?.[0]?.date || "";

  // Messpunkte gehören zu genau einem Foto.
  const dropMarks = (v: View) => { const b = { ...balance }; if (isBalanceView(v)) delete b[v]; setBalance(b); };

  async function submit() {
    if (!hoof || !count) return;
    setErr(null);
    let check: HoofCheckRow | null = null;
    try {
      setBusy("Huf-Check wird angelegt …");
      if (a.schutz) localStorage.setItem("hufcheck-schutz", a.schutz);
      check = await must<HoofCheckRow>(sb.from("hoof_checks").insert({
        horse_id: horse.id, hoof, date: today(), answers: { ...a, letzte_pflege: lastCareDate || null, ...(Object.keys(balance).length ? { balance } : {}) },
      }).select().single());
      let i = 0;
      for (const v of VIEWS) {
        const f = photos[v.id];
        if (!f) continue;
        setBusy(`Foto ${++i} von ${count} wird hochgeladen …`);
        const { path, mime } = await uploadFile(f, "hufcheck");
        await must(sb.from("media").insert({
          horse_id: horse.id, path, mime, caption: v.id, ref_type: "hoof_check", ref_id: check.id,
          taken_at: f.lastModified ? new Date(f.lastModified).toISOString() : null,
        }));
      }
      setBusy("Claude sieht sich den Huf an. Das dauert etwa eine Minute …");
      const { result } = await ai<{ result: HoofResult }>({ action: "hoof_check", check_id: check.id });
      refreshAll();
      void syncImmich();
      // Fenster inzwischen geschlossen: Ergebnis nicht aufdrängen, es steht im Verlauf.
      if (alive.current) onDone({ ...check, result, ampel: result.ampel, status: "fertig" });
    } catch (e) {
      setErr((e instanceof Error ? e.message : String(e)) + (check ? " Der Check ist gespeichert und kann im Verlauf erneut ausgewertet werden." : ""));
      refreshAll();
    } finally { setBusy(null); }
  }

  return (
    <Sheet title="Huf-Check" onClose={onClose} closeLabel={busy ? "Schließen" : "Abbrechen"} footer={
      step === 1
        ? <button className="btn" disabled={!hoof || !count} onClick={() => setStep(2)}>{!hoof ? "Huf wählen" : !count ? "Mindestens ein Foto" : "Weiter: Fragen"}</button>
        : <button className="btn" disabled={!!busy} onClick={submit}>{busy ? "Läuft …" : "Auswerten lassen"}</button>
    }>
      {step === 1 ? (
        <>
          <h3>Welcher Huf?</h3>
          <div className="hoof-grid">
            {(Object.keys(HOOF_NAMES) as HoofKey[]).map((k) => (
              <button key={k} className={`hoof-cell pick ${hoof === k ? "on" : ""}`} onClick={() => setHoof(k)}><strong>{HOOF_NAMES[k]}</strong></button>
            ))}
          </div>
          <PhotoTips />
          <h3>Fotos {count > 0 && `(${count})`}</h3>
          <p className="muted small">Am wichtigsten sind Sohle und seitlich. Jede weitere Perspektive macht die Einschätzung sicherer.{!hoof && " Wähle zuerst oben den Huf, dann zeigt die Kamera das letzte Foto als Schablone."}</p>
          {VIEWS.map((v) => <PhotoSlot key={v.id} view={v} file={photos[v.id]} hoof={hoof} earlier={earlier}
            marks={isBalanceView(v.id) ? balance[v.id] : undefined}
            onMarks={(m) => setBalance({ ...balance, [v.id]: m })}
            onFile={(f) => { setPhotos({ ...photos, [v.id]: f }); dropMarks(v.id); }}
            onRemove={() => { const p = { ...photos }; delete p[v.id]; setPhotos(p); dropMarks(v.id); }} />)}
        </>
      ) : (
        <>
          <button className="link" onClick={() => setStep(1)}>‹ Zurück zu den Fotos</button>
          <p className="muted small">{hoof && HOOF_NAMES[hoof]} · {count} Foto{count === 1 ? "" : "s"}. Die Fragen helfen, Dinge einzuschätzen, die man auf Fotos nicht sieht. Alles ist freiwillig.</p>
          <Choice label="Lahmt das Pferd?" value={a.lahmheit} onChange={set("lahmheit")} options={[["nein", "Nein"], ["leicht", "Leicht"], ["deutlich", "Deutlich"], ["kaum_auftreten", "Tritt kaum auf"]]} />
          <Choice label="Wärme am Huf (Handrücken an die Wand, mit anderen Hufen vergleichen)" value={a.waerme} onChange={set("waerme")} options={[["normal", "Normal"], ["warm", "Wärmer als sonst"], ["heiss", "Heiß"], ["unbekannt", "Weiß nicht"]]} />
          <Choice label="Pulsation (seitlich hinten am Fesselkopf fühlen)" value={a.pulsation} onChange={set("pulsation")} options={[["nicht", "Nicht fühlbar"], ["leicht", "Leicht fühlbar"], ["pochend", "Deutlich pochend"], ["unbekannt", "Weiß nicht"]]} />
          <label className="check-row"><input type="checkbox" checked={a.mehrere_hufe} onChange={(e) => set("mehrere_hufe")(e.target.checked)} /> Wärme oder Pulsation an mehreren Hufen</label>
          <Choice label="Haltung und Verhalten" value={a.haltung} onChange={set("haltung")} options={[["normal", "Normal"], ["entlastet", "Entlastet diesen Huf"], ["saegebock", "Vorderbeine nach vorn gestellt"], ["liegt_viel", "Liegt auffällig viel"]]} />
          <Choice label="Geruch an Strahl und Sohle" value={a.geruch} onChange={set("geruch")} options={[["normal", "Normal"], ["faulig", "Faulig"]]} />
          <Choice label="Ausfluss oder Masse" value={a.ausfluss} onChange={set("ausfluss")} options={[["nein", "Nichts"], ["schwarz", "Schwarz, schmierig"], ["eiter", "Eiter"], ["blut", "Blut"]]} />
          <Choice label="Hufschutz" value={a.schutz} onChange={set("schutz")} options={[["barhuf", "Barhuf"], ["beschlag", "Beschlagen"], ["hufschuhe", "Hufschuhe"]]} />
          <Choice label="Boden zurzeit" value={a.boden} onChange={set("boden")} options={[["trocken", "Eher trocken"], ["nass", "Nass/matschig"], ["gemischt", "Wechselnd"]]} />
          <div className="row2">
            <Field label="Letzte Hufbearbeitung" hint={lastCare.data?.[0] ? "aus dem Hufpflege-Protokoll" : undefined}>
              <input type="date" value={lastCareDate} onChange={(e) => set("letzte_pflege")(e.target.value)} />
            </Field>
          </div>
          <Field label="Was ist dir aufgefallen? (optional)"><textarea rows={2} value={a.notiz} onChange={(e) => set("notiz")(e.target.value)} placeholder="z. B. seit gestern fühlig auf Schotter" /></Field>
          {(a.haltung === "saegebock" || a.pulsation === "pochend" || a.waerme === "heiss" || a.lahmheit === "kaum_auftreten") && (
            <div className="alert"><strong>Das sind Warnzeichen.</strong> Bitte jetzt den Tierarzt anrufen. Den Check kannst du trotzdem zur Dokumentation speichern.</div>
          )}
          <Busy on={!!busy}>{busy}</Busy>
          {busy && <p className="muted small">Du kannst das Fenster schließen. Solange die App offen bleibt, läuft der Check weiter und erscheint danach im Verlauf.</p>}
          <ErrorBox error={err} />
        </>
      )}
    </Sheet>
  );
}

function PhotoSlot({ view, file, hoof, earlier, marks, onMarks, onFile, onRemove }: {
  view: (typeof VIEWS)[number]; file?: File; hoof: HoofKey | null; earlier: HoofCheckRow[];
  marks?: Marks; onMarks: (m: Marks) => void; onFile: (f: File) => void; onRemove: () => void;
}) {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  const [camera, setCamera] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  // Neuestes Foto desselben Hufs aus derselben Perspektive, auch wenn der letzte Check sie nicht enthielt.
  const ids = earlier.map((c) => c.id);
  const prev = useData(async () => ({ hoof, media: ids.length
    ? await must<Media[]>(sb.from("media").select("*").eq("ref_type", "hoof_check").in("ref_id", ids).eq("caption", view.id).order("created_at", { ascending: false }).limit(1))
    : [] }), [hoof, ids.join(), view.id]);
  // Nach einem Hufwechsel nie kurz das Foto des vorigen Hufs zeigen.
  const last = prev.data?.hoof === hoof ? prev.data.media[0] : undefined;
  const prevPath = last?.path;
  const prevDate = last && fmtDate(earlier.find((c) => c.id === last.ref_id)?.date ?? last.created_at);
  return (
    <div className={`photo-slot ${file ? "done" : ""}`}>
      <div className="slot-icon"><ViewIcon view={view.id} /></div>
      <div className="slot-text">
        <strong>{view.title}{view.optional ? " (optional)" : ""}</strong>
        <div className="small muted">{view.how}</div>
        {prevPath && !file && <div className="small muted slot-prev"><Img path={prevPath} className="mini" /> Letztes Foto vom {prevDate}</div>}
        <div className="slot-actions">
          <button type="button" className="btn small" disabled={!hoof} onClick={() => setCamera(true)}>📷 {file ? "Neu aufnehmen" : "Kamera"}</button>
          <FilePick label="Mediathek" multiple={false} className="btn small secondary" onFiles={(f) => onFile(f[0])} />
          {file && hoof && isBalanceView(view.id) && <button type="button" className="btn small secondary" onClick={() => setMeasuring(true)}>📐 {marks ? "Ausgemessen ✓" : "Ausmessen"}</button>}
          {file && <button className="link danger small" onClick={onRemove}>Entfernen</button>}
        </div>
      </div>
      {url && <img src={url} alt="" className="slot-thumb" />}
      {camera && hoof && (
        <GhostCamera title={`${HOOF_NAMES[hoof]} · ${view.title}`} hint={view.how} ghostPath={prevPath} ghostLabel={prevDate}
          guide={isBalanceView(view.id) ? { view: view.id, mirror: hoof[1] === "r" } : undefined}
          onShot={(f) => { setCamera(false); onFile(f); }} onClose={() => setCamera(false)} />
      )}
      {measuring && url && hoof && isBalanceView(view.id) && (
        <BalanceMarker view={view.id} hoof={hoof} title={`${HOOF_NAMES[hoof]} · ${view.title}`} url={url} initial={marks}
          onSave={(m) => { onMarks(m); setMeasuring(false); }} onClose={() => setMeasuring(false)} />
      )}
    </div>
  );
}

// ---------- Ergebnis ----------

function CheckResult({ horse, check, onClose }: { horse: Horse; check: HoofCheckRow; onClose: () => void }) {
  const media = useData(() => must<Media[]>(sb.from("media").select("*").eq("ref_type", "hoof_check").eq("ref_id", check.id).order("created_at")), [check.id]);
  const prevId = check.result?.vergleich_mit?.id;
  const prevMedia = useData(async () => prevId ? must<Media[]>(sb.from("media").select("*").eq("ref_type", "hoof_check").eq("ref_id", prevId)) : [], [prevId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [wissen, setWissen] = useState<HufEintrag | null>(null);
  const [lb, setLb] = useState<Media | null>(null);
  const [share, setShare] = useState(false);
  const r = check.result;

  async function run() {
    setBusy(true); setErr(null);
    try { await ai({ action: "hoof_check", check_id: check.id }); refreshAll(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }
  async function del() {
    if (!confirm("Huf-Check mit Fotos löschen?")) return;
    const paths = (media.data ?? []).map((m) => m.path);
    await removePhotos(paths);
    await must(sb.from("media").delete().eq("ref_type", "hoof_check").eq("ref_id", check.id));
    await must(sb.from("hoof_checks").delete().eq("id", check.id));
    refreshAll(); onClose();
  }

  const pairs = (media.data ?? []).map((m) => ({ now: m, before: (prevMedia.data ?? []).find((p) => p.caption === m.caption) }));

  return (
    <Sheet title={`${HOOF_NAMES[check.hoof]} · ${fmtDate(check.date)}`} onClose={onClose}>
      {!r ? (
        <div className="card">
          <p>Dieser Check wurde noch nicht ausgewertet.</p>
          <button className="btn" disabled={busy} onClick={run}>Jetzt auswerten</button>
          <Busy on={busy}>Claude sieht sich den Huf an …</Busy>
          <ErrorBox error={err} />
        </div>
      ) : (
        <>
          <div className={`ampel ${r.ampel}`}>
            <div className="ampel-lights"><span className="l rot" /><span className="l gelb" /><span className="l gruen" /></div>
            <div>
              <div className="ampel-label">{AMPEL[r.ampel].label}: {AMPEL[r.ampel].text}</div>
              <div className="ampel-title">{r.titel}</div>
            </div>
          </div>
          {(r.ansprechpartner === "tierarzt_sofort" || r.ampel === "rot") && (
            <div className="alert"><strong>{WHO[r.ansprechpartner]}.</strong> Die Einschätzung ersetzt keine Untersuchung.</div>
          )}
          <p>{r.zusammenfassung}</p>
          {r.regel_hinweis && <div className="warn small">{r.regel_hinweis}</div>}
          {!r.bildqualitaet.ausreichend && (
            <div className="warn small"><strong>Fotos nur eingeschränkt beurteilbar.</strong> {r.bildqualitaet.hinweise.join(" ")}</div>
          )}
          <button className="btn secondary share-btn" onClick={() => setShare(true)}>📤 An Hufschmied oder Tierarzt senden</button>

          <div className="card">
            <h3>Empfehlung</h3>
            <p><strong>{WHO[r.ansprechpartner]}.</strong> {r.empfehlung}</p>
            {r.bis_dahin.length > 0 && (<><h3>Was du jetzt tun kannst</h3><ul>{r.bis_dahin.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
            {r.fuer_den_termin.length > 0 && (<><h3>Für den Termin</h3><ul>{r.fuer_den_termin.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
          </div>

          <div className="card">
            <h3>Was Claude sieht</h3>
            <ul className="obs">
              {r.beobachtungen.map((b, i) => <li key={i} className={b.auffaellig ? "hit" : ""}><strong>{b.perspektive}:</strong> {b.befund}</li>)}
            </ul>
          </div>

          {r.moegliche_ursachen.length > 0 && (
            <div className="card">
              <h3>Mögliche Ursachen (keine Diagnose)</h3>
              {r.moegliche_ursachen.map((u, i) => {
                const e = HUFWISSEN.find((x) => x.id === u.id);
                return (
                  <div key={i} className="cause">
                    <div className="goal-head">
                      <strong>{u.name}</strong>
                      <span className={`badge est-${u.einschaetzung}`}>{u.einschaetzung === "moeglich" ? "möglich" : u.einschaetzung}</span>
                    </div>
                    <div className="small">{u.begruendung}</div>
                    {e && <button className="link small" onClick={() => setWissen(e)}>Im Hufwissen nachlesen ›</button>}
                  </div>
                );
              })}
            </div>
          )}

          {r.vergleich && (
            <div className="card">
              <h3>Vergleich mit {r.vergleich_mit ? fmtDate(r.vergleich_mit.date) : "früher"}</h3>
              <p>{r.vergleich}</p>
            </div>
          )}
        </>
      )}

      <BalanceCard check={check} media={media.data ?? []} />

      <h3>Fotos{prevId ? " (links früher, rechts jetzt)" : ""}</h3>
      {pairs.map(({ now, before }) => (
        <div key={now.id} className="compare">
          <div className="small muted">{VIEWS.find((v) => v.id === now.caption)?.title ?? now.caption}</div>
          <div className={before ? "compare-row" : ""}>
            {before && <Img path={before.path} className="compare-img" onClick={() => setLb(before)} />}
            <Img path={now.path} className="compare-img" onClick={() => setLb(now)} />
          </div>
        </div>
      ))}
      <AnswersView a={check.answers} />
      <div className="note small">Die KI-Einschätzung ist eine Hilfe zum Beobachten und Dokumentieren. Sie ersetzt weder Tierarzt noch Hufschmied.</div>
      {r && <button className="link small" disabled={busy} onClick={run}>{busy ? "Wird neu ausgewertet …" : "Neu auswerten"}</button>}
      <ErrorBox error={r ? err : null} />
      <button className="link danger" onClick={del}>Huf-Check löschen</button>
      {wissen && <WissenSheet e={wissen} onClose={() => setWissen(null)} />}
      {lb && <Lightbox media={lb} onClose={() => setLb(null)} />}
      {share && r && (
        <ShareSheet horse={horse} title={`Huf-Check ${HOOF_NAMES[check.hoof]} · ${fmtDate(check.date)}`} onClose={() => setShare(false)}
          paths={(media.data ?? []).map((m) => m.path)} text={hoofCheckText(horse, check, r)} />
      )}
    </Sheet>
  );
}

function hoofCheckText(horse: Horse, c: HoofCheckRow, r: HoofResult) {
  const a = c.answers;
  const angaben = [
    a.lahmheit && `Lahmheit: ${a.lahmheit}`, a.waerme && `Wärme: ${a.waerme}`, a.pulsation && `Pulsation: ${a.pulsation}`,
    a.haltung && `Haltung: ${a.haltung}`, a.ausfluss && a.ausfluss !== "nein" && `Ausfluss: ${a.ausfluss}`, a.geruch && `Geruch: ${a.geruch}`,
    a.schutz && `Hufschutz: ${a.schutz}`, a.letzte_pflege && `letzte Bearbeitung: ${fmtDate(a.letzte_pflege)}`, a.notiz && `Notiz: ${a.notiz}`,
  ].filter(Boolean).map((x) => String(x).replace(/_/g, " "));
  return [
    `Hallo, hier ein Huf-Update zu ${horse.name}${horse.breed ? ` (${horse.breed})` : ""}.`,
    ``,
    `${HOOF_NAMES[c.hoof]}, Fotos vom ${fmtDate(c.date)}`,
    angaben.length ? `Meine Beobachtungen: ${angaben.join(", ")}` : null,
    c.answers.balance ? `Am Foto gemessen (± 5° bzw. 10 %): ${balanceText(c.answers.balance, c.hoof)}` : null,
    ``,
    `KI-Einschätzung (Ampel ${AMPEL[r.ampel].label}): ${r.titel}`,
    r.zusammenfassung,
    r.vergleich ? `Vergleich mit ${r.vergleich_mit ? fmtDate(r.vergleich_mit.date) : "früher"}: ${r.vergleich}` : null,
    ``,
    `Kannst du dir das bitte ansehen? Die Einschätzung stammt aus der App und ist keine Diagnose.`,
  ].filter((x) => x !== null).join("\n");
}

function AnswersView({ a }: { a: Answers }) {
  const items = [
    ["Lahmheit", a.lahmheit], ["Wärme", a.waerme], ["Pulsation", a.pulsation], ["Haltung", a.haltung],
    ["Mehrere Hufe", a.mehrere_hufe ? "ja" : ""], ["Geruch", a.geruch], ["Ausfluss", a.ausfluss], ["Hufschutz", a.schutz],
    ["Letzte Bearbeitung", a.letzte_pflege ? fmtDate(a.letzte_pflege) : ""], ["Boden", a.boden], ["Notiz", a.notiz],
  ].filter(([, v]) => v);
  if (!items.length) return null;
  return (
    <details className="card">
      <summary className="small">Deine Angaben</summary>
      <dl className="kv">{items.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{String(v).replace(/_/g, " ")}</dd></Fragment>)}</dl>
    </details>
  );
}

// ---------- Hufwissen ----------

function Hufwissen() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<HufEintrag | null>(null);
  const needle = q.trim().toLowerCase();
  const hits = HUFWISSEN.filter((e) => !needle || [e.name, e.auch ?? "", e.kurz, ...e.sichtbar].join(" ").toLowerCase().includes(needle));
  const cats = Object.keys(KATEGORIEN) as Kategorie[];
  return (
    <>
      <p className="muted small">Kompakte Übersicht der häufigsten Hufprobleme. Claude nutzt dieselbe Übersicht beim Huf-Check.</p>
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen, z. B. Strahl, Riss, Rehe" />
      {cats.map((c) => {
        const list = hits.filter((e) => e.kategorie === c);
        if (!list.length) return null;
        return (
          <div key={c}>
            <h3>{KATEGORIEN[c]}</h3>
            {list.map((e) => (
              <div key={e.id} className="card tap" onClick={() => setOpen(e)}>
                <div className="goal-head">
                  <strong>{e.name}</strong>
                  {e.id !== "gesund" && <span className={`badge urg-${e.dringlichkeit}`}>{DRINGLICHKEIT[e.dringlichkeit]}</span>}
                </div>
                <div className="small muted">{e.kurz}</div>
              </div>
            ))}
          </div>
        );
      })}
      {hits.length === 0 && <Empty>Nichts gefunden.</Empty>}
      <p className="muted small">Quellen: GPM-Leitfaden Hufrehe (Bundestierärztekammer), DocCheck Flexikon, tierärztlich verifizierte Ratgeber. Kein Ersatz für Tierarzt oder Hufschmied.</p>
      {open && <WissenSheet e={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function WissenSheet({ e, onClose }: { e: HufEintrag; onClose: () => void }) {
  return (
    <Sheet title={e.name} onClose={onClose}>
      {e.auch && <div className="muted small">Auch: {e.auch}</div>}
      {e.id !== "gesund" && <span className={`badge urg-${e.dringlichkeit}`}>{DRINGLICHKEIT[e.dringlichkeit]}</span>}
      <p>{e.kurz}</p>
      <h3>{e.id === "gesund" ? "Merkmale" : "Woran man es sieht"}</h3>
      <ul>{e.sichtbar.map((x, i) => <li key={i}>{x}</li>)}</ul>
      {e.weitere_zeichen.length > 0 && (<><h3>Weitere Zeichen</h3><ul>{e.weitere_zeichen.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
      <h3>Ursachen</h3><p>{e.ursachen}</p>
      <h3>Was tun</h3><p>{e.was_tun}</p>
      <div className="muted small">Am besten zu sehen: {e.beste_perspektive}</div>
    </Sheet>
  );
}

/** Kleine Vorschau für die Übersicht: Ampel des letzten Checks je Huf. */
export function useHoofStatus(horseId: string) {
  const list = useChecks(horseId);
  return useMemo(() => {
    const m: Partial<Record<HoofKey, HoofCheckRow>> = {};
    for (const c of list.data ?? []) if (c.status === "fertig" && !m[c.hoof]) m[c.hoof] = c;
    return m;
  }, [list.data]);
}
