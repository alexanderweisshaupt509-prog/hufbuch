import { useEffect, useState } from "react";
import type { Session as AuthSession } from "@supabase/supabase-js";
import { Horse, must, sb, useData } from "./lib/supabase";
import { Img } from "./components/ui";
import Login from "./pages/Login";
import HorseForm from "./pages/HorseForm";
import Today from "./pages/Today";
import Training from "./pages/Training";
import Diary from "./pages/Diary";
import Health from "./pages/Health";
import Settings from "./pages/Settings";
import Expenses from "./pages/Expenses";

export type Tab = "heute" | "training" | "tagebuch" | "gesundheit" | "ausgaben";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "heute", label: "Heute", icon: "☀︎" },
  { id: "training", label: "Training", icon: "◎" },
  { id: "tagebuch", label: "Tagebuch", icon: "✎" },
  { id: "gesundheit", label: "Gesundheit", icon: "✚" },
  { id: "ausgaben", label: "Ausgaben", icon: "€" },
];

export default function App() {
  const [session, setSession] = useState<AuthSession | null | undefined>(undefined);
  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <div className="splash">Hufbuch</div>;
  if (!session) return <Login />;
  return <Main key={session.user.id} />;
}

function Main() {
  const horses = useData(() => must<Horse[]>(sb.from("horses").select("*").order("created_at")), []);
  const [horseId, setHorseId] = useState<string | null>(() => localStorage.getItem("horse"));
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || "heute");
  const [settings, setSettings] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener("online", on); addEventListener("offline", off);
    return () => { removeEventListener("online", on); removeEventListener("offline", off); };
  }, []);
  useEffect(() => { history.replaceState(null, "", "#" + tab); window.scrollTo(0, 0); }, [tab]);

  const list = horses.data ?? [];
  const horse = list.find((h) => h.id === horseId) ?? list[0];
  useEffect(() => { if (horse) localStorage.setItem("horse", horse.id); }, [horse]);

  if (horses.loading && !horses.data) return <div className="splash">Hufbuch</div>;
  if (horses.error) return <div className="page"><div className="error">{horses.error}</div><button className="btn" onClick={horses.reload}>Erneut versuchen</button></div>;
  if (!horse) {
    return (
      <div className="page onboarding">
        <h1>Willkommen im Hufbuch</h1>
        <p className="muted">Leg zuerst dein Pferd oder Pony an. Alles Weitere hängt daran.</p>
        <HorseForm inline onSaved={(h) => { setHorseId(h.id); horses.reload(); }} />
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="horse-switch">
          <Img path={horse.photo_path} className="avatar" />
          {list.length > 1 ? (
            <select value={horse.id} onChange={(e) => setHorseId(e.target.value)} aria-label="Tier wählen">
              {list.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          ) : (
            <strong>{horse.name}</strong>
          )}
        </div>
        <button className="icon-btn" onClick={() => setSettings(true)} aria-label="Einstellungen">⚙︎</button>
      </header>
      {!online && <div className="offline">Offline – Einträge lassen sich erst wieder mit Netz speichern.</div>}

      <main className="page">
        {tab === "heute" && <Today horse={horse} go={setTab} />}
        {tab === "training" && <Training horse={horse} />}
        {tab === "tagebuch" && <Diary horse={horse} />}
        {tab === "gesundheit" && <Health horse={horse} />}
        {tab === "ausgaben" && <Expenses horses={list} />}
      </main>

      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            <span className="tab-icon" aria-hidden>{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {settings && (
        <Settings
          horses={list}
          current={horse}
          onClose={() => setSettings(false)}
          onSelect={(id) => setHorseId(id)}
          reload={horses.reload}
        />
      )}
    </div>
  );
}
