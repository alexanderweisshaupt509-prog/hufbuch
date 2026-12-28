import { PointerEvent as RPointerEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BalanceView, fmtValue, implausible, LINES, Marks, measure, POINTS, Pt } from "../lib/balance";
import { Img } from "./ui";

const GRAB = 32; // so nah (px) muss der Finger an einem Punkt sein, um ihn zu greifen
const ZOOM = 3;
const LOUPE = 132;

/** Messpunkte auf einem Huf-Foto setzen und verschieben. Quelle: gespeichertes Foto (path) oder neue Aufnahme (url). */
export default function BalanceMarker({ view, hoof, title, path, url, initial, onSave, onClose }: {
  view: BalanceView; hoof: "vl" | "vr" | "hl" | "hr"; title: string; path?: string; url?: string; initial?: Marks;
  onSave: (m: Marks) => void | Promise<void>; onClose: () => void;
}) {
  const defs = POINTS[view];
  const stage = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [pts, setPts] = useState<Record<string, Pt>>(initial?.points ?? {});
  const [drag, setDrag] = useState<{ id: string; pointer: number; dx: number; dy: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const next = defs.find((d) => !pts[d.id]);
  const marks: Marks = { ratio: ratio ?? 1, points: pts };
  const odd = !next && !!ratio && implausible(view, marks);
  const active = drag ? defs.find((d) => d.id === drag.id) : next;
  const size = () => stage.current!.getBoundingClientRect();
  const clamp = (n: number) => Math.max(0, Math.min(1, n));

  function down(e: RPointerEvent) {
    if (!ratio || drag || busy) return;
    const r = size();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const near = defs.filter((d) => pts[d.id])
      .map((d) => ({ id: d.id, dx: pts[d.id][0] * r.width - x, dy: pts[d.id][1] * r.height - y }))
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))[0];
    const hit = near && Math.hypot(near.dx, near.dy) <= GRAB ? near : null;
    if (!hit && !next) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (hit) setDrag({ ...hit, pointer: e.pointerId });
    else {
      setPts({ ...pts, [next!.id]: [clamp(x / r.width), clamp(y / r.height)] });
      setDrag({ id: next!.id, pointer: e.pointerId, dx: 0, dy: 0 });
    }
  }
  function move(e: RPointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const r = size();
    setPts((p) => ({ ...p, [drag.id]: [clamp((e.clientX - r.left + drag.dx) / r.width), clamp((e.clientY - r.top + drag.dy) / r.height)] }));
  }
  const up = (e: RPointerEvent) => { if (drag?.pointer === e.pointerId) setDrag(null); };

  function undo() {
    const last = [...defs].reverse().find((d) => pts[d.id]);
    if (!last) return;
    const p = { ...pts }; delete p[last.id]; setPts(p);
  }
  async function save() {
    setBusy(true); setErr(null);
    try { await onSave(marks); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }

  const photo = (cls: string, main = false) => {
    const loaded = (i: HTMLImageElement) => { if (main) setRatio(i.naturalWidth / i.naturalHeight); };
    return url ? <img src={url} alt="" className={cls} draggable={false} onLoad={(e) => loaded(e.currentTarget)} onError={() => setFailed(true)} />
      : <Img path={path} className={cls} onLoad={loaded} onFail={() => main && setFailed(true)} />;
  };
  const values = ratio && !next ? measure({ [view]: marks }, hoof) : [];
  const box = stage.current?.getBoundingClientRect();
  const at = drag && pts[drag.id];

  return createPortal(
    <div className="cam mark" role="dialog" aria-label={`Ausmessen: ${title}`} onClick={(e) => e.stopPropagation()}>
      <div className="cam-head">
        <strong>{active ? `${defs.indexOf(active) + 1} von ${defs.length}: ${active.name}` : title}</strong>
        <div className="small">
          {failed ? "Das Foto konnte nicht geladen werden." : !ratio ? "Foto wird geladen …"
            : active ? `${active.how}. Finger auflegen und mit der Lupe genau hinschieben.`
            : odd ? "" : "Alle Punkte sitzen? Zum Korrigieren einen Punkt anfassen und ziehen."}
        </div>
      </div>
      <div className="cam-area">
        <div ref={stage} className="cam-stage mark-stage" style={{ aspectRatio: ratio ?? 3 / 4, width: `min(100cqw, ${100 * (ratio ?? 3 / 4)}cqh)` }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {photo("cam-shot", true)}
          <svg className="mark-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {LINES[view].filter(([a, b]) => pts[a] && pts[b]).map(([a, b]) => (
              <line key={a + b} x1={pts[a][0] * 100} y1={pts[a][1] * 100} x2={pts[b][0] * 100} y2={pts[b][1] * 100} vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
          {defs.map((d, i) => pts[d.id] && (
            <span key={d.id} className={`mark-pt ${drag?.id === d.id ? "on" : ""}`} style={{ left: `${pts[d.id][0] * 100}%`, top: `${pts[d.id][1] * 100}%` }}><b>{i + 1}</b></span>
          ))}
          {at && box && (
            <div className={`mark-loupe ${at[0] < 0.5 ? "r" : "l"}`} style={{ width: LOUPE, height: LOUPE }}>
              <div style={{ position: "absolute", width: box.width * ZOOM, height: box.height * ZOOM, left: LOUPE / 2 - at[0] * box.width * ZOOM, top: LOUPE / 2 - at[1] * box.height * ZOOM }}>
                {photo("mark-loupe-img")}
              </div>
              <i />
            </div>
          )}
        </div>
      </div>
      <div className="cam-foot">
        <div className="mark-info" aria-live="polite">
          {err ?? (odd ? "Die Punkte ergeben keine sinnvolle Hufform. Bitte prüfen, ob einer vertauscht oder verrutscht ist."
            : values.map((v) => <span key={v.id}>{v.name} <strong>{fmtValue(v)}</strong></span>))}
        </div>
        <button type="button" className="mark-undo" disabled={!Object.keys(pts).length || busy} onClick={undo}>↶ Letzten Punkt entfernen</button>
        <div className="btn-row">
          <button type="button" className="btn secondary" onClick={onClose}>Abbrechen</button>
          <button type="button" className="btn" disabled={!ratio || !!next || odd || busy} onClick={save}>{busy ? "Speichert …" : "Übernehmen"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
