// Fotos nach Immich umziehen. Die App lädt Fotos zuerst in den Bucket "media" (funktioniert auch, wenn der
// Heimserver aus ist). Die Edge Function "immich" bringt sie von dort nach Immich.
import { ai, forgetUrls, refreshAll } from "./supabase";

export type ImmichStatus = { configured: boolean; ok: boolean; stored: number; waiting: number; problem: string | null };
type SyncResult = { configured: boolean; moved: string[]; waiting: number; problem: string | null };

let running: Promise<void> | null = null;
let again = false;

/** Wartende Fotos übertragen. Läuft im Hintergrund, Fehler zeigt nur die Seite Einstellungen. */
export function syncImmich(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    let any = false;
    try {
      do {
        again = false;
        for (;;) {
          const r = await ai<SyncResult>({ action: "sync" }, "immich");
          if (r.moved.length) { any = true; forgetUrls(r.moved); }
          if (!r.moved.length || !r.waiting || r.problem) break;
        }
      } while (again);
    } catch { /* kein Netz oder Funktion noch nicht ausgerollt: beim nächsten Mal */ }
    finally {
      running = null;
      if (any) refreshAll();
    }
  })();
  return running;
}

export const immichStatus = () => ai<ImmichStatus>({ action: "status" }, "immich");
