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
  { id: "heute", label: "Heute", icon: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" },
  { id: "training", label: "Training", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" },
  { id: "tagebuch", label: "Tagebuch", icon: "M5 4h11l3 3v13H5zM9 10h7M9 14h7" },
  { id: "gesundheit", label: "Gesundheit", icon: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" },
  { id: "ausgaben", label: "Ausgaben", icon: "M17 6.5A6 6 0 1 0 17 17.5M4 10h9M4 14h9" },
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
            <svg className="tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={t.icon} />
            </svg>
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
