import { useEffect, useMemo, useRef, useState } from "react";
import { fmtDate, Horse, Media, must, sb, useData } from "../lib/supabase";
import { Empty, ErrorBox, Img, Lightbox, Segmented } from "../components/ui";
import ShareSheet from "../components/ShareSheet";
import { HOOF_NAMES, HoofKey } from "./HoofCheck";

type Photo = { m: Media; date: string; hoof: HoofKey | null; view: string; source: "check" | "pflege" };
const VIEW_NAMES: Record<string, string> = { sohle: "Sohle", seitlich: "Seitlich", vorne: "Von vorne", ballen: "Ballen", pferd: "Haltung", pflege: "Hufpflege" };
type HoofFilter = HoofKey | "alle";

/** Zwei Huf-Fotos aus verschiedenen Zeiten nebeneinander oder per Schieberegler vergleichen. */
export default function HoofCompare({ horse }: { horse: Horse }) {
  const data = useData(async () => {
    const [checks, care, media] = await Promise.all([
      must<{ id: string; hoof: HoofKey; date: string }[]>(sb.from("hoof_checks").select("id, hoof, date").eq("horse_id", horse.id)),
      must<{ id: string; date: string }[]>(sb.from("hoof_care").select("id, date").eq("horse_id", horse.id)),
      must<Media[]>(sb.from("media").select("*").eq("horse_id", horse.id).in("ref_type", ["hoof_check", "hoof"]).order("taken_at")),
    ]);
    const byCheck = new Map(checks.map((c) => [c.id, c]));
    const byCare = new Map(care.map((c) => [c.id, c]));
    const out: Photo[] = [];
    for (const m of media) {
      if (m.mime && !m.mime.startsWith("image/")) continue;
      if (m.ref_type === "hoof_check") {
        const c = byCheck.get(m.ref_id ?? "");
        if (c) out.push({ m, date: c.date, hoof: c.hoof, view: m.caption ?? "sohle", source: "check" });
      } else {
        const c = byCare.get(m.ref_id ?? "");
        out.push({ m, date: (m.taken_at ?? "").slice(0, 10) || c?.date || m.created_at.slice(0, 10), hoof: null, view: "pflege", source: "pflege" });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.m.created_at.localeCompare(b.m.created_at));
  }, [horse.id]);

  const all = data.data ?? [];
  const [hoof, setHoof] = useState<HoofFilter>(() => (sessionStorage.getItem("cmp-hoof") as HoofFilter) || "alle");
  const [view, setView] = useState<string>(() => sessionStorage.getItem("cmp-view") || "sohle");
  const views = useMemo(() => Object.keys(VIEW_NAMES).filter((v) => all.some((p) => p.view === v)), [all]);
  const effView = views.includes(view) ? view : views[0] ?? "sohle";
  const list = useMemo(() => all.filter((p) => p.view === effView && (hoof === "alle" || p.source === "pflege" || p.hoof === hoof)), [all, effView, hoof]);

  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const [slot, setSlot] = useState<"a" | "b">("a");
  const [mode, setMode] = useState<"nebeneinander" | "schieber">("nebeneinander");
  const [lb, setLb] = useState<Media | null>(null);
  const [share, setShare] = useState(false);

  // Bei neuem Filter: ältestes und neuestes Foto vorauswählen
  const listKey = list.map((p) => p.m.id).join();
  useEffect(() => {
    setA(list.length > 1 ? list[0].m.id : null);
    setB(list.length ? list[list.length - 1].m.id : null);
    setSlot("a");
  }, [listKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const pa = list.find((p) => p.m.id === a) ?? null;
  const pb = list.find((p) => p.m.id === b) ?? null;
  const [left, right] = pa && pb && pa.date > pb.date ? [pb, pa] : [pa, pb];
  const days = left && right ? Math.round((new Date(right.date).getTime() - new Date(left.date).getTime()) / 86400000) : null;
  const label = (p: Photo) => `${p.hoof ? HOOF_NAMES[p.hoof] : "Hufpflege"} · ${fmtDate(p.date)}`;

  function pick(p: Photo) {
    if (slot === "a") { setA(p.m.id); setSlot("b"); } else { setB(p.m.id); setSlot("a"); }
  }
  const pickHoof = (v: HoofFilter) => { setHoof(v); sessionStorage.setItem("cmp-hoof", v); };
  const pickView = (v: string) => { setView(v); sessionStorage.setItem("cmp-view", v); };

  if (data.loading && !data.data) return <div className="busy"><div className="spinner" />Fotos werden geladen …</div>;
  if (!all.length) return (
    <>
      <ErrorBox error={data.error} />
      <Empty>Noch keine Huf-Fotos. Sie kommen aus dem Huf-Check und aus Hufpflege-Einträgen mit Fotos.</Empty>
    </>
  );

  return (
    <div className="cmp">
      <p className="muted small">Gleicher Huf, gleiche Perspektive, zwei Zeitpunkte. So siehst du, ob sich Risse, Strahl oder Hufform verändern.</p>
      <div className="chips">
        {(["alle", "vl", "vr", "hl", "hr"] as const).map((k) => (
          <button key={k} className={`chip ${hoof === k ? "on" : ""}`} onClick={() => pickHoof(k)}>{k === "alle" ? "Alle Hufe" : HOOF_NAMES[k]}</button>
        ))}
      </div>
      <div className="chips">
        {views.map((v) => <button key={v} className={`chip ${effView === v ? "on" : ""}`} onClick={() => pickView(v)}>{VIEW_NAMES[v]}</button>)}
      </div>

      {list.length < 2 ? (
        <Empty>Für diese Auswahl gibt es {list.length === 1 ? "erst ein Foto" : "noch keine Fotos"}. Zum Vergleichen braucht es mindestens zwei, z. B. aus zwei Huf-Checks.</Empty>
      ) : (
        <>
          <div className="cmp-slots">
            <button className={`cmp-slot ${slot === "a" ? "on" : ""}`} onClick={() => setSlot("a")}>
              <span className="cmp-slot-k">Foto 1</span>{pa ? label(pa) : "antippen und unten wählen"}
            </button>
            <button className={`cmp-slot ${slot === "b" ? "on" : ""}`} onClick={() => setSlot("b")}>
              <span className="cmp-slot-k">Foto 2</span>{pb ? label(pb) : "antippen und unten wählen"}
            </button>
          </div>
          <div className="cmp-strip" aria-label="Fotos zur Auswahl">
            {list.map((p) => {
              const n = p.m.id === a ? "1" : p.m.id === b ? "2" : null;
              return (
                <button key={p.m.id} className={`cmp-thumb ${n ? "on" : ""}`} onClick={() => pick(p)}>
                  <Img path={p.m.path} />
                  {n && <span className="cmp-badge">{n}</span>}
                  <span className="cmp-date">{new Date(p.date + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" })}</span>
                </button>
              );
            })}
          </div>
          <p className="hint">Erst oben „Foto 1“ oder „Foto 2“ antippen, dann unten das gewünschte Foto.</p>

          {left && right && (
            <>
              <Segmented value={mode} onChange={setMode} options={[{ value: "nebeneinander", label: "Nebeneinander" }, { value: "schieber", label: "Schieberegler" }]} />
              {mode === "nebeneinander" ? (
                <div className="cmp-side">
                  {[left, right].map((p, i) => (
                    <figure key={i} className="cmp-fig">
                      <Img path={p.m.path} className="cmp-img" onClick={() => setLb(p.m)} />
                      <figcaption><strong>{i === 0 ? "Früher" : "Später"}</strong> · {fmtDate(p.date)}{p.hoof && hoof === "alle" ? ` · ${HOOF_NAMES[p.hoof]}` : ""}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : (
                <Slider before={left} after={right} />
              )}
              {days !== null && (
                <div className="cmp-meta">
                  <span>{days === 0 ? "Am selben Tag" : `${days} ${days === 1 ? "Tag" : "Tage"} dazwischen`}{days >= 56 ? ` (ca. ${Math.round(days / 7)} Wochen)` : ""}</span>
                  <button className="link small" onClick={() => { setA(b); setB(a); }}>⇄ Tauschen</button>
                </div>
              )}
              <button className="btn secondary" onClick={() => setShare(true)}>📤 Vergleich an Hufschmied oder Tierarzt senden</button>
            </>
          )}
        </>
      )}
      {lb && <Lightbox media={lb} onClose={() => setLb(null)} />}
      {share && left && right && (
        <ShareSheet horse={horse} onClose={() => setShare(false)}
          title={`Huf-Vergleich ${VIEW_NAMES[effView]}${left.hoof ? ` · ${HOOF_NAMES[left.hoof]}` : ""}`}
          paths={[left.m.path, right.m.path]}
          text={[
            `Hallo, hier ein Foto-Vergleich vom Huf von ${horse.name}${horse.breed ? ` (${horse.breed})` : ""}:`,
            ``,
            `${VIEW_NAMES[effView]}, ${left.hoof ? HOOF_NAMES[left.hoof] : "Hufpflege"} am ${fmtDate(left.date)}`,
            `${VIEW_NAMES[effView]}, ${right.hoof ? HOOF_NAMES[right.hoof] : "Hufpflege"} am ${fmtDate(right.date)}`,
            days ? `(${days} Tage dazwischen)` : null,
            ``,
            `Was meinst du zur Entwicklung?`,
          ].filter((x) => x !== null).join("\n")} />
      )}
    </div>
  );
}

function Slider({ before, after }: { before: Photo; after: Photo }) {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const move = (x: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r) setPos(Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100)));
  };
  return (
    <>
      <div ref={box} className="cmp-slider"
        onPointerDown={(e) => { drag.current = true; (e.target as Element).setPointerCapture?.(e.pointerId); move(e.clientX); }}
        onPointerMove={(e) => drag.current && move(e.clientX)}
        onPointerUp={() => { drag.current = false; }} onPointerCancel={() => { drag.current = false; }}>
        <Img path={after.m.path} className="cmp-layer" />
        <div className="cmp-clip" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}><Img path={before.m.path} className="cmp-layer" /></div>
        <div className="cmp-handle" style={{ left: `${pos}%` }}><span>⇆</span></div>
        <span className="cmp-tag l">{fmtDate(before.date)}</span>
        <span className="cmp-tag r">{fmtDate(after.date)}</span>
      </div>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Überblenden zwischen früher und später" className="cmp-range" />
    </>
  );
}
