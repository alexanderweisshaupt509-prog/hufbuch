import { Fragment, ReactElement, useMemo, useState } from "react";
import {
  fmtDate, HealthRecord, Horse, Media, must, refreshAll, removePhotos, sb, today, uploadFile, useData, ai,
} from "../lib/supabase";
import { syncImmich } from "../lib/immich";
import { Busy, Empty, ErrorBox, Field, FilePick, Img, Lightbox, Segmented, Sheet, useAlive } from "../components/ui";
import { Choice } from "./HoofCheck";
import ShareSheet from "../components/ShareSheet";
import { Ampel, ANSPRECHPARTNER, CheckDef, CheckKind, CHECKS, CheckView } from "../../supabase/functions/ai/checks.ts";
import { WissensEintrag, Wissensbereich } from "../../supabase/functions/ai/wissen.ts";

type BodyResult = {
  ampel: Ampel; ampel_ki?: Ampel; regel_hinweis?: string; titel: string; zusammenfassung: string;
  bildqualitaet: { ausreichend: boolean; hinweise: string[] };
  beobachtungen: { perspektive: string; befund: string; auffaellig: boolean }[];
  moegliche_ursachen: { id: string | null; name: string; einschaetzung: "unwahrscheinlich" | "moeglich" | "wahrscheinlich"; begruendung: string }[];
  kennzahlen: { name: string; wert: string; erklaerung: string }[];
  vergleich: string | null; vergleich_mit?: { id: string; date: string } | null;
  empfehlung: string; ansprechpartner: string; bis_dahin: string[]; fuer_den_termin: string[];
};
export type BodyCheckRow = {
  id: string; horse_id: string; kind: CheckKind; date: string; answers: Record<string, string>; result: BodyResult | null;
  ampel: Ampel | null; status: "neu" | "fertig" | "fehler"; created_at: string;
};

const AMPEL: Record<Ampel, { label: string; text: string }> = {
  gruen: { label: "Grün", text: "Unauffällig" },
  gelb: { label: "Gelb", text: "Beobachten / beim nächsten Termin ansprechen" },
  rot: { label: "Rot", text: "Tierarzt anrufen" },
};

// ---------- Piktogramme ----------

function Icon({ name }: { name: string }) {
  const s = { fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const paths: Record<string, ReactElement> = {
    pferd: <><path {...s} d="M12 30c4-6 10-8 18-8h16l6-8 4 4-4 8v8l-4 4H22l-6 4" /><path {...s} d="M20 38l-4 18M26 38l2 18M42 38l-2 18M48 34l4 22" /></>,
    hals: <><path {...s} d="M14 56c2-14 8-26 18-34l10-12 8 4-4 10c-2 8-2 18 2 32" /><path {...s} d="M30 22c4-4 8-6 12-6" strokeDasharray="3 4" /></>,
    hinten: <><path {...s} d="M16 22c0-8 8-12 16-12s16 4 16 12v8" /><path {...s} d="M16 22v10l-2 24M48 30l2 26M32 12v20" /></>,
    vorne: <><circle {...s} cx="32" cy="14" r="7" /><path {...s} d="M20 26h24l-2 10H22z" /><path {...s} d="M24 36l-2 22M40 36l2 22" /></>,
    ruecken: <><path {...s} d="M8 36c8-10 16-12 24-10s16 2 24-6" /><path {...s} d="M8 44c8-6 16-8 24-6s16 0 24-6" strokeDasharray="3 4" /></>,
    zaehne_vorn: <><path {...s} d="M10 22c14-8 30-8 44 0M10 42c14 8 30 8 44 0" /><path {...s} d="M18 22v10M26 20v12M32 20v12M38 20v12M46 22v10M18 42v-10M26 44V32M32 44V32M38 44V32M46 42V32" /></>,
    zaehne_seite: <><path {...s} d="M8 20h30c8 0 14 4 18 12-4 8-10 12-18 12H8" /><path {...s} d="M38 26l10 6-10 6" /></>,
    kopf: <><path {...s} d="M20 8h24l4 20-6 28H22l-6-28z" /><circle {...s} cx="26" cy="22" r="2" /><circle {...s} cx="38" cy="22" r="2" /><path {...s} d="M26 48h12" /></>,
    kiefer: <><path {...s} d="M8 18h28c10 0 18 6 20 16-4 10-12 16-24 16-10 0-18-4-24-10" /><circle {...s} cx="30" cy="40" r="5" /></>,
    heu: <><circle {...s} cx="22" cy="36" r="10" /><circle {...s} cx="42" cy="30" r="8" /><path {...s} d="M14 34c6 2 12 0 16-4M36 28c4 2 8 2 12-2" /></>,
  };
  return <svg viewBox="0 0 64 64" className="view-icon" aria-hidden>{paths[name] ?? paths.pferd}</svg>;
}

// ---------- Panel ----------

export default function BodyCheckPanel({ horse, kind }: { horse: Horse; kind: CheckKind }) {
  const def = CHECKS[kind];
  const [seg, setSeg] = useState<"checks" | "wissen">("checks");
  return (
    <>
      <Segmented value={seg} onChange={setSeg} options={[{ value: "checks", label: def.title }, { value: "wissen", label: kind === "zaehne" ? "Zahnwissen" : "Haltungswissen" }]} />
      {seg === "checks" ? <Checks horse={horse} def={def} /> : <WissenList b={def.wissen} />}
    </>
  );
}

export function useBodyChecks(horseId: string) {
  return useData(() => must<BodyCheckRow[]>(sb.from("body_checks").select("*").eq("horse_id", horseId).order("created_at", { ascending: false })), [horseId]);
}

function Checks({ horse, def }: { horse: Horse; def: CheckDef }) {
  const all = useBodyChecks(horse.id);
  const list = (all.data ?? []).filter((c) => c.kind === def.kind);
  const [newOpen, setNewOpen] = useState(false);
  const [open, setOpen] = useState<BodyCheckRow | null>(null);
  return (
    <>
      <div className="card">
        <p className="small">{def.intro} <strong>Das ist keine Diagnose.</strong></p>
        <button className="btn" onClick={() => setNewOpen(true)}>🔍 Neuen {def.title} starten</button>
      </div>
      <div className="alert small"><strong>Sofort Tierarzt:</strong> {def.alarm.replace(/^Sofort Tierarzt,? ?/, "")}</div>
      <h3>Verlauf</h3>
      <ErrorBox error={all.error} />
      {list.length === 0 && !all.loading && <Empty>Noch kein {def.title}.</Empty>}
      {list.map((c) => (
        <div key={c.id} className="card tap" onClick={() => setOpen(c)}>
          <div className="goal-head">
            <strong><span className={`dot ${c.ampel ?? "leer"}`} /> {c.result?.titel ?? (c.status === "neu" ? "Noch nicht ausgewertet" : "Auswertung fehlgeschlagen")}</strong>
            <span className="muted small">{fmtDate(c.date)}</span>
          </div>
          {!!c.result?.kennzahlen?.length && <div className="small muted">{c.result.kennzahlen.map((k) => `${k.name}: ${k.wert}`).join(" · ")}</div>}
        </div>
      ))}
      {newOpen && <NewCheck horse={horse} def={def} prev={list.find((c) => c.status === "fertig")} onClose={() => setNewOpen(false)} onDone={(c) => { setNewOpen(false); setOpen(c); }} />}
      {open && <CheckResult horse={horse} def={def} check={list.find((x) => x.id === open.id) ?? open} onClose={() => setOpen(null)} />}
    </>
  );
}

// ---------- Neuer Check ----------

function Tips({ def }: { def: CheckDef }) {
  const key = `check-tipps-${def.kind}`;
  const [open, setOpen] = useState(() => !localStorage.getItem(key));
  return (
    <div className="card">
      <button className="link tips-toggle" onClick={() => { setOpen(!open); localStorage.setItem(key, "1"); }}>{open ? "▾" : "▸"} So gelingen die Fotos</button>
      {open && <ul className="tips">{def.tips.map(([k, v]) => <li key={k}><strong>{k}:</strong> {v}</li>)}</ul>}
    </div>
  );
}

function NewCheck({ horse, def, prev, onClose, onDone }: { horse: Horse; def: CheckDef; prev?: BodyCheckRow; onClose: () => void; onDone: (c: BodyCheckRow) => void }) {
  const lastDental = useData(async () => def.kind === "zaehne"
    ? must<HealthRecord[]>(sb.from("health_records").select("*").eq("horse_id", horse.id).eq("type", "zahn").order("date", { ascending: false }).limit(1))
    : [], [horse.id, def.kind]);
  const alive = useAlive();
  const [step, setStep] = useState<1 | 2>(1);
  const [photos, setPhotos] = useState<Record<string, File>>({});
  const [a, setA] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const count = Object.keys(photos).length;
  const dq = def.dateQuestion;
  const dateVal = dq ? (a[dq.id] ?? lastDental.data?.[0]?.date ?? "") : "";
  const red = def.questions.some((q) => q.rot?.[a[q.id]]);

  async function submit() {
    setErr(null);
    let check: BodyCheckRow | null = null;
    try {
      setBusy("Check wird angelegt …");
      const answers = { ...a, ...(dq ? { [dq.id]: dateVal } : {}) };
      check = await must<BodyCheckRow>(sb.from("body_checks").insert({ horse_id: horse.id, kind: def.kind, date: today(), answers }).select().single());
      let i = 0;
      for (const v of def.views) {
        const f = photos[v.id];
        if (!f) continue;
        setBusy(`Foto ${++i} von ${count} wird hochgeladen …`);
        const { path, mime } = await uploadFile(f, `check-${def.kind}`);
        await must(sb.from("media").insert({
          horse_id: horse.id, path, mime, caption: v.id, ref_type: "body_check", ref_id: check.id,
          taken_at: f.lastModified ? new Date(f.lastModified).toISOString() : null,
        }));
      }
      setBusy("Claude sieht sich die Fotos an. Das dauert etwa eine Minute …");
      const { result } = await ai<{ result: BodyResult }>({ action: "body_check", check_id: check.id });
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
    <Sheet title={def.title} onClose={onClose} closeLabel={busy ? "Schließen" : "Abbrechen"} footer={
      step === 1
        ? <button className="btn" disabled={!count} onClick={() => setStep(2)}>{count ? "Weiter: Fragen" : "Mindestens ein Foto"}</button>
        : <button className="btn" disabled={!!busy} onClick={submit}>{busy ? "Läuft …" : "Auswerten lassen"}</button>
    }>
      {step === 1 ? (
        <>
          <Tips def={def} />
          <h3>Fotos {count > 0 && `(${count})`}</h3>
          {def.views.map((v) => <Slot key={v.id} view={v} file={photos[v.id]} prevId={prev?.id}
            onFile={(f) => setPhotos({ ...photos, [v.id]: f })}
            onRemove={() => { const p = { ...photos }; delete p[v.id]; setPhotos(p); }} />)}
        </>
      ) : (
        <>
          <button className="link" onClick={() => setStep(1)}>‹ Zurück zu den Fotos</button>
          <p className="muted small">{count} Foto{count === 1 ? "" : "s"}. Die Fragen helfen bei allem, was man auf Fotos nicht sieht. Alles ist freiwillig.</p>
          {def.questions.map((q) => <Choice key={q.id} label={q.label} value={a[q.id] ?? ""} options={q.options} onChange={(v) => setA({ ...a, [q.id]: v })} />)}
          {dq && (
            <div className="row2">
              <Field label={dq.label} hint={lastDental.data?.[0] ? "aus den Tierarzt-Einträgen" : undefined}>
                <input type="date" value={dateVal} onChange={(e) => setA({ ...a, [dq.id]: e.target.value })} />
              </Field>
            </div>
          )}
          <Field label="Was ist dir aufgefallen? (optional)"><textarea rows={2} value={a.notiz ?? ""} onChange={(e) => setA({ ...a, notiz: e.target.value })} /></Field>
          {red && <div className="alert"><strong>Das sind Warnzeichen.</strong> Bitte jetzt den Tierarzt anrufen. Den Check kannst du trotzdem zur Dokumentation speichern.</div>}
          <Busy on={!!busy}>{busy}</Busy>
          {busy && <p className="muted small">Du kannst das Fenster schließen. Solange die App offen bleibt, läuft der Check weiter und erscheint danach im Verlauf.</p>}
          <ErrorBox error={err} />
        </>
      )}
    </Sheet>
  );
}

function Slot({ view, file, prevId, onFile, onRemove }: { view: CheckView; file?: File; prevId?: string; onFile: (f: File) => void; onRemove: () => void }) {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  const prev = useData(async () => prevId
    ? must<Media[]>(sb.from("media").select("*").eq("ref_type", "body_check").eq("ref_id", prevId).eq("caption", view.id).limit(1))
    : [], [prevId, view.id]);
  const prevPath = prev.data?.[0]?.path;
  return (
    <div className={`photo-slot ${file ? "done" : ""}`}>
      <div className="slot-icon"><Icon name={view.icon} /></div>
      <div className="slot-text">
        <strong>{view.title}{view.optional ? " (optional)" : ""}</strong>
        <div className="small muted">{view.how}</div>
        {prevPath && !file && <div className="small muted slot-prev"><Img path={prevPath} className="mini" /> So sah es letztes Mal aus</div>}
        <div className="slot-actions">
          <FilePick label={file ? "Ersetzen" : "📷 Foto"} multiple={false} className="btn small secondary" onFiles={(f) => onFile(f[0])} />
          {file && <button className="link danger small" onClick={onRemove}>Entfernen</button>}
        </div>
      </div>
      {url && <img src={url} alt="" className="slot-thumb" />}
    </div>
  );
}

// ---------- Ergebnis ----------

function CheckResult({ horse, def, check, onClose }: { horse: Horse; def: CheckDef; check: BodyCheckRow; onClose: () => void }) {
  const media = useData(() => must<Media[]>(sb.from("media").select("*").eq("ref_type", "body_check").eq("ref_id", check.id).order("created_at")), [check.id]);
  const prevId = check.result?.vergleich_mit?.id;
  const prevMedia = useData(async () => prevId ? must<Media[]>(sb.from("media").select("*").eq("ref_type", "body_check").eq("ref_id", prevId)) : [], [prevId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [wissen, setWissen] = useState<WissensEintrag | null>(null);
  const [lb, setLb] = useState<Media | null>(null);
  const [share, setShare] = useState(false);
  const r = check.result;
  const who = r ? ANSPRECHPARTNER[r.ansprechpartner] ?? r.ansprechpartner : "";

  async function run() {
    setBusy(true); setErr(null);
    try { await ai({ action: "body_check", check_id: check.id }); refreshAll(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }
  async function del() {
    if (!confirm("Check mit Fotos löschen?")) return;
    const paths = (media.data ?? []).map((m) => m.path);
    await removePhotos(paths);
    await must(sb.from("media").delete().eq("ref_type", "body_check").eq("ref_id", check.id));
    await must(sb.from("body_checks").delete().eq("id", check.id));
    refreshAll(); onClose();
  }
  const pairs = (media.data ?? []).map((m) => ({ now: m, before: (prevMedia.data ?? []).find((p) => p.caption === m.caption) }));

  return (
    <Sheet title={`${def.title} · ${fmtDate(check.date)}`} onClose={onClose}>
      {!r ? (
        <div className="card">
          <p>Dieser Check wurde noch nicht ausgewertet.</p>
          <button className="btn" disabled={busy} onClick={run}>Jetzt auswerten</button>
          <Busy on={busy}>Claude sieht sich die Fotos an …</Busy>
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
          {r.ampel === "rot" && <div className="alert"><strong>{who}.</strong> Die Einschätzung ersetzt keine Untersuchung.</div>}
          <p>{r.zusammenfassung}</p>
          {r.regel_hinweis && <div className="warn small">{r.regel_hinweis}</div>}
          {!r.bildqualitaet.ausreichend && <div className="warn small"><strong>Fotos nur eingeschränkt beurteilbar.</strong> {r.bildqualitaet.hinweise.join(" ")}</div>}
          <button className="btn secondary share-btn" onClick={() => setShare(true)}>📤 An Tierarzt senden</button>
          {r.kennzahlen?.length > 0 && (
            <div className="card">
              <h3>Einschätzung</h3>
              <dl className="kv">{r.kennzahlen.map((k) => <Fragment key={k.name}><dt>{k.name}</dt><dd><strong>{k.wert}</strong><div className="small muted">{k.erklaerung}</div></dd></Fragment>)}</dl>
            </div>
          )}
          <div className="card">
            <h3>Empfehlung</h3>
            <p><strong>{who}.</strong> {r.empfehlung}</p>
            {r.bis_dahin.length > 0 && (<><h3>Was du jetzt tun kannst</h3><ul>{r.bis_dahin.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
            {r.fuer_den_termin.length > 0 && (<><h3>Für den Termin</h3><ul>{r.fuer_den_termin.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
          </div>
          <div className="card">
            <h3>Was Claude sieht</h3>
            <ul className="obs">{r.beobachtungen.map((b, i) => <li key={i} className={b.auffaellig ? "hit" : ""}><strong>{b.perspektive}:</strong> {b.befund}</li>)}</ul>
          </div>
          {r.moegliche_ursachen.length > 0 && (
            <div className="card">
              <h3>Mögliche Ursachen (keine Diagnose)</h3>
              {r.moegliche_ursachen.map((u, i) => {
                const e = def.wissen.eintraege.find((x) => x.id === u.id);
                return (
                  <div key={i} className="cause">
                    <div className="goal-head"><strong>{u.name}</strong><span className={`badge est-${u.einschaetzung}`}>{u.einschaetzung === "moeglich" ? "möglich" : u.einschaetzung}</span></div>
                    <div className="small">{u.begruendung}</div>
                    {e && <button className="link small" onClick={() => setWissen(e)}>Im Wissen nachlesen ›</button>}
                  </div>
                );
              })}
            </div>
          )}
          {r.vergleich && <div className="card"><h3>Vergleich mit {r.vergleich_mit ? fmtDate(r.vergleich_mit.date) : "früher"}</h3><p>{r.vergleich}</p></div>}
        </>
      )}
      <h3>Fotos{prevId ? " (links früher, rechts jetzt)" : ""}</h3>
      {pairs.map(({ now, before }) => (
        <div key={now.id} className="compare">
          <div className="small muted">{def.views.find((v) => v.id === now.caption)?.title ?? now.caption}</div>
          <div className={before ? "compare-row" : ""}>
            {before && <Img path={before.path} className="compare-img" onClick={() => setLb(before)} />}
            <Img path={now.path} className="compare-img" onClick={() => setLb(now)} />
          </div>
        </div>
      ))}
      <div className="note small">Die KI-Einschätzung ist eine Hilfe zum Beobachten und Dokumentieren. Sie ersetzt keinen Tierarzt.</div>
      {r && <button className="link small" disabled={busy} onClick={run}>{busy ? "Wird neu ausgewertet …" : "Neu auswerten"}</button>}
      <ErrorBox error={r ? err : null} />
      <button className="link danger" onClick={del}>Check löschen</button>
      {wissen && <WissenSheet b={def.wissen} e={wissen} onClose={() => setWissen(null)} />}
      {lb && <Lightbox media={lb} onClose={() => setLb(null)} />}
      {share && r && (
        <ShareSheet horse={horse} title={`${def.title} · ${fmtDate(check.date)}`} onClose={() => setShare(false)}
          paths={(media.data ?? []).map((m) => m.path)}
          text={[
            `Hallo, hier ein Update zu ${horse.name}${horse.breed ? ` (${horse.breed})` : ""}: ${def.title} vom ${fmtDate(check.date)}.`,
            ``,
            `KI-Einschätzung (Ampel ${AMPEL[r.ampel].label}): ${r.titel}`,
            r.zusammenfassung,
            ...(r.kennzahlen?.length ? [r.kennzahlen.map((k) => `${k.name}: ${k.wert}`).join(", ")] : []),
            ...(r.vergleich ? [`Vergleich mit ${r.vergleich_mit ? fmtDate(r.vergleich_mit.date) : "früher"}: ${r.vergleich}`] : []),
            ``,
            `Kannst du dir das bitte ansehen? Die Einschätzung stammt aus der App und ist keine Diagnose.`,
          ].join("\n")} />
      )}
    </Sheet>
  );
}

// ---------- Wissen ----------

function WissenList({ b }: { b: Wissensbereich }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<WissensEintrag | null>(null);
  const needle = q.trim().toLowerCase();
  const hits = b.eintraege.filter((e) => !needle || [e.name, e.auch ?? "", e.kurz, ...e.sichtbar, ...e.weitere_zeichen].join(" ").toLowerCase().includes(needle));
  return (
    <>
      <p className="muted small">Kompakte Übersicht. Claude nutzt dieselbe Übersicht beim Check.</p>
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen …" />
      {Object.entries(b.kategorien).map(([c, label]) => {
        const list = hits.filter((e) => e.kategorie === c);
        if (!list.length) return null;
        return (
          <div key={c}>
            <h3>{label}</h3>
            {list.map((e) => (
              <div key={e.id} className="card tap" onClick={() => setOpen(e)}>
                <div className="goal-head">
                  <strong>{e.name}</strong>
                  {e.id !== "gesund" && <span className={`badge urg-${e.dringlichkeit === "fachmann" ? "hufschmied" : e.dringlichkeit}`}>{b.dringlichkeit[e.dringlichkeit]}</span>}
                </div>
                <div className="small muted">{e.kurz}</div>
              </div>
            ))}
          </div>
        );
      })}
      {hits.length === 0 && <Empty>Nichts gefunden.</Empty>}
      <p className="muted small">Quellen: Tierärztliche Hochschule Hannover, Universität Leipzig, DocCheck Flexikon, Henneke Body Condition Score. Kein Ersatz für den Tierarzt.</p>
      {open && <WissenSheet b={b} e={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function WissenSheet({ b, e, onClose }: { b: Wissensbereich; e: WissensEintrag; onClose: () => void }) {
  return (
    <Sheet title={e.name} onClose={onClose}>
      {e.auch && <div className="muted small">Auch: {e.auch}</div>}
      {e.id !== "gesund" && <span className={`badge urg-${e.dringlichkeit === "fachmann" ? "hufschmied" : e.dringlichkeit}`}>{b.dringlichkeit[e.dringlichkeit]}</span>}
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
