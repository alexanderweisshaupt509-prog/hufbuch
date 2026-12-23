import { useEffect, useState } from "react";
import type { Session as AuthSession } from "@supabase/supabase-js";
import { fmtDate, Horse, isNetworkError, must, sb, storedSession, useData } from "./lib/supabase";
import { askPersistentStorage, discardJob, flush, Job, onToast, startSync, usePending } from "./lib/offline";
import { Img, Sheet } from "./components/ui";
import SharedView, { shareTokenFromHash } from "./pages/SharedView";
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
  const shareToken = shareTokenFromHash();
  if (shareToken) return <SharedView token={shareToken} />;
  return <AuthGate />;
}

function AuthGate() {
  const [session, setSession] = useState<AuthSession | null | undefined>(undefined);
  useEffect(() => {
    const load = () => sb.auth.getSession().then(({ data, error }) => {
      // Offline kann das abgelaufene Zugangs-Token nicht erneuert werden. Dann mit der gespeicherten
      // Anmeldung weiterarbeiten statt die Anmeldeseite zu zeigen.
      if (!data.session && error && isNetworkError(error)) setSession(storedSession());
      else setSession(data.session);
    });
    load();
    const { data } = sb.auth.onAuthStateChange((e, s) => { if (e !== "INITIAL_SESSION") setSession(s); });
    addEventListener("online", load);
    return () => { data.subscription.unsubscribe(); removeEventListener("online", load); };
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
  const [toast, setToast] = useState<string | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const pending = usePending();

  useEffect(() => { askPersistentStorage(); return startSync(); }, []);
  useEffect(() => onToast((m) => setToast(m)), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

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
        <div className="topbar-right">
          {pending.length > 0 && (
            <button className={`sync-pill ${pending.some((j) => j.error) ? "err" : ""}`} onClick={() => setQueueOpen(true)}>
              ⟳ {pending.length} {pending.length === 1 ? "wartet" : "warten"}
            </button>
          )}
          <button className="icon-btn" onClick={() => setSettings(true)} aria-label="Einstellungen">⚙︎</button>
        </div>
      </header>
      {!online && <div className="offline">Offline – du kannst trotzdem eintragen. Alles wird übertragen, sobald wieder Netz da ist.</div>}
      {toast && <div className="toast" role="status" onClick={() => setToast(null)}>{toast}</div>}

      <main className="page">
        {tab === "heute" && <Today horse={horse} horses={list} go={setTab} />}
        {tab === "training" && <Training horse={horse} />}
        {tab === "tagebuch" && <Diary horse={horse} />}
        {tab === "gesundheit" && <Health horse={horse} horses={list} />}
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

      {queueOpen && pending.length > 0 && <QueueSheet jobs={pending} online={online} onClose={() => setQueueOpen(false)} />}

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

function QueueSheet({ jobs, online, onClose }: { jobs: Job[]; online: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Noch nicht übertragen" onClose={onClose} closeLabel="Schließen" footer={
      <button className="btn" disabled={!online || busy} onClick={async () => { setBusy(true); await flush(); setBusy(false); }}>
        {!online ? "Wartet auf Netz" : busy ? "Wird übertragen …" : "Jetzt übertragen"}
      </button>
    }>
      <p className="muted small">Diese Einträge sind sicher auf dem iPhone gespeichert und werden automatisch übertragen, sobald wieder Netz da ist. Die App muss dafür einmal geöffnet sein.</p>
      {jobs.map((j) => (
        <div key={j.id} className="card">
          <div className="goal-head">
            <strong>{j.label}</strong>
            <span className="muted small">{fmtDate(j.preview?.date ?? new Date(j.createdAt).toISOString())}</span>
          </div>
          {j.preview?.text && <div className="small">{j.preview.text}</div>}
          {j.photos.length > 0 && <div className="muted small">{j.photos.length} {j.photos.length === 1 ? "Foto" : "Fotos"}</div>}
          {j.error && (
            <>
              <div className="error small">Konnte nicht übertragen werden: {j.error}</div>
              <button className="link danger small" onClick={() => { if (confirm("Diesen Eintrag verwerfen? Er ist dann weg.")) void discardJob(j.id); }}>Verwerfen</button>
            </>
          )}
        </div>
      ))}
    </Sheet>
  );
}
