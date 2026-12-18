import { useEffect, useRef, useState } from "react";
import { Field } from "./ui";

// Web Speech API: in Safari als webkitSpeechRecognition. In der Home-Bildschirm-App nicht immer verfügbar,
// deshalb gibt es immer auch das Textfeld (Diktat über das Mikrofon der iPhone-Tastatur).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = any;
const SpeechRec: (new () => Rec) | undefined =
  typeof window !== "undefined" ? ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => Rec) | undefined : undefined;

/** Spracheingabe mit Textfeld als Rückfall. */
export function useSpeech() {
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [canListen, setCanListen] = useState(!!SpeechRec);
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

  return { text, setText, listening, canListen, err, setErr, start, stop, area };
}

/** Mikrofon-Knopf und Textfeld. */
export function DictationInput({ s, placeholder, rows = 4 }: { s: ReturnType<typeof useSpeech>; placeholder: string; rows?: number }) {
  return (
    <>
      {s.canListen && (
        <button className={`mic ${s.listening ? "on" : ""}`} onClick={s.listening ? s.stop : s.start} aria-label={s.listening ? "Aufnahme beenden" : "Aufnahme starten"}>
          <span className="mic-icon">🎤</span>
          <span>{s.listening ? "Ich höre zu … tippen zum Beenden" : "Tippen und sprechen"}</span>
        </button>
      )}
      <Field label={s.canListen ? "Erkannter Text (kannst du korrigieren)" : "Text"} hint={s.canListen ? undefined : "Tippe ins Feld und dann auf das Mikrofon unten rechts auf der Tastatur."}>
        <textarea ref={s.area} rows={rows} value={s.text} onChange={(e) => s.setText(e.target.value)} autoFocus={!s.canListen} placeholder={placeholder} />
      </Field>
    </>
  );
}
