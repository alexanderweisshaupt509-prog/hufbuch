import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FilePick, Img } from "./ui";

const OPACITY_KEY = "schablone-deckkraft";
const DEFAULT_RATIO = 3 / 4; // Hochformat wie die iPhone-Kamera

type Problem = "verweigert" | "fehlt";

/**
 * Kamera mit Schablone: blendet das letzte Foto halbtransparent über das Kamerabild ein, damit Abstand und
 * Winkel passen. Der sichtbare Ausschnitt ist genau das, was gespeichert wird, im Format des letzten Fotos.
 */
export default function GhostCamera({ title, hint, ghostPath, ghostLabel, guide, onShot, onClose }: {
  title: string; hint: string; ghostPath?: string; ghostLabel?: string;
  /** Umriss als Hilfe, solange es kein letztes Foto gibt */
  guide?: { view: "seitlich" | "vorne"; mirror: boolean }; onShot: (f: File) => void; onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ratio, setRatio] = useState(DEFAULT_RATIO);
  const [ghost, setGhost] = useState<"laedt" | "da" | "fehler">("laedt");
  const [opacity, setOpacity] = useState(() => Number(localStorage.getItem(OPACITY_KEY) ?? 45));
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    setReady(false); setProblem(null);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Kamera nicht verfügbar");
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
        // Während der Rückfrage abgebrochen: Kamera sofort wieder freigeben.
        if (stopped || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play().catch(() => {});
      } catch (e) {
        if (!stopped) setProblem((e as { name?: string })?.name === "NotAllowedError" ? "verweigert" : "fehlt");
      }
    })();
    // iOS beendet oder pausiert die Kamera, wenn die App in den Hintergrund geht.
    const back = () => {
      if (document.visibilityState !== "visible" || !stream) return;
      if (stream.getVideoTracks().some((t) => t.readyState === "ended")) setAttempt((n) => n + 1);
      else void video.current?.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", back);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [attempt]);

  // Kommt ohne Netz gar kein Link zustande, meldet das Bild keinen Fehler. Lädt es später doch, erscheint es.
  useEffect(() => {
    if (ghost !== "laedt") return;
    const t = setTimeout(() => setGhost("fehler"), 10000);
    return () => clearTimeout(t);
  }, [ghost]);

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  function shoot() {
    const v = video.current;
    if (!v?.videoWidth) return;
    // Gleicher mittiger Ausschnitt wie in der Anzeige (object-fit: cover)
    const wide = v.videoWidth / v.videoHeight > ratio;
    const w = Math.round(wide ? v.videoHeight * ratio : v.videoWidth);
    const h = Math.round(wide ? v.videoHeight : v.videoWidth / ratio);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, w, h);
    c.toBlob((b) => {
      if (!b) return;
      const file = new File([b], "huf.jpg", { type: "image/jpeg", lastModified: Date.now() });
      setShot({ file, url: URL.createObjectURL(b) });
    }, "image/jpeg", 0.92);
  }

  const changeOpacity = (n: number) => { setOpacity(n); localStorage.setItem(OPACITY_KEY, String(n)); };

  return createPortal(
    <div className="cam" role="dialog" aria-label={`Kamera: ${title}`} onClick={(e) => e.stopPropagation()}>
      <div className="cam-head">
        <strong>{title}</strong>
        <div className="small">
          {problem ? hint : !ghostPath ? (guide ? "Huf in den Umriss bringen, untere Linie auf den Boden. Handy tief und gerade halten." : hint)
            : ghost === "fehler" ? "Das letzte Foto konnte nicht geladen werden. Du kannst trotzdem fotografieren."
            : ghost === "laedt" ? "Letztes Foto wird geladen …"
            : shot ? "Passt es zum letzten Foto?"
            : `Huf mit dem letzten Foto${ghostLabel ? ` (${ghostLabel})` : ""} zur Deckung bringen.${ratio > 1 ? " Handy quer halten." : ""}`}
        </div>
      </div>

      <div className="cam-area">
        {problem ? (
          <div className="cam-problem">
            <p><strong>{problem === "verweigert" ? "Hufbuch darf die Kamera nicht benutzen." : "Die Kamera ließ sich nicht starten."}</strong></p>
            <p>{problem === "verweigert" ? "Tippe auf „Erneut versuchen“ und dann auf „Erlauben“." : "Vielleicht nutzt gerade eine andere App die Kamera."} Ohne Schablone geht es auch mit der normalen Kamera.</p>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>Erneut versuchen</button>
              <FilePick label="Normale Kamera" multiple={false} capture onFiles={(f) => onShot(f[0])} />
            </div>
          </div>
        ) : (
          <div className="cam-stage" style={{ aspectRatio: ratio, width: `min(100cqw, ${100 * ratio}cqh)` }}>
            <video ref={video} playsInline muted autoPlay onLoadedData={() => setReady(true)} />
            {shot && <img src={shot.url} alt="Aufgenommenes Foto" className="cam-shot" />}
            {ghostPath && (
              <div className="cam-ghost" style={{ opacity: ghost === "da" ? opacity / 100 : 0 }}>
                <Img path={ghostPath} onLoad={(i) => { setRatio(i.naturalWidth / i.naturalHeight); setGhost("da"); }} onFail={() => setGhost("fehler")} />
              </div>
            )}
            {!shot && guide && (!ghostPath || ghost === "fehler")
              ? <Guide {...guide} /> : !shot && <div className="cam-cross" />}
          </div>
        )}
      </div>

      <div className="cam-foot">
        {ghost === "da" && !problem && (
          <label className="cam-opacity">
            <span>Letztes Foto</span>
            <input type="range" min={0} max={100} value={opacity} onChange={(e) => changeOpacity(Number(e.target.value))} aria-label="Deckkraft des letzten Fotos" />
          </label>
        )}
        {shot ? (
          <div className="btn-row">
            <button type="button" className="btn secondary" onClick={() => setShot(null)}>Nochmal</button>
            <button type="button" className="btn" onClick={() => onShot(shot.file)}>Übernehmen</button>
          </div>
        ) : (
          <div className="cam-bar">
            <button type="button" className="cam-cancel" onClick={onClose}>Abbrechen</button>
            {!problem && <button type="button" className="cam-shutter" disabled={!ready} onClick={shoot} aria-label="Foto aufnehmen" />}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Umriss von Huf und Fessel. Seitlich zeigt die Zehe bei linken Hufen (von außen gesehen) nach links. */
function Guide({ view, mirror }: { view: "seitlich" | "vorne"; mirror: boolean }) {
  return (
    <svg className="cam-guide" viewBox="0 0 300 400" aria-hidden>
      <path d="M0 330H300" />
      {view === "seitlich"
        ? <path transform={mirror ? "translate(300 0) scale(-1 1)" : undefined} d="M60 330L130 235L190 135M60 330H205L240 275L130 235M240 275L265 165" />
        : <path d="M80 330L105 230H195L220 330M112 230L120 120M188 230L180 120" />}
    </svg>
  );
}
