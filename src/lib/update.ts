/**
 * Neue Versionen selbst übernehmen. iOS lässt Home-Bildschirm-Apps oft tagelang im Speicher, dann bliebe
 * trotz Veröffentlichung die alte Version sichtbar. Deshalb beim Zurückkehren in die App nach einer neuen
 * Version suchen und neu laden, sobald gerade nichts eingegeben wird.
 */
export function startUpdates() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  // Beim allerersten Start übernimmt der Service Worker ebenfalls, das ist aber kein Update.
  let hadController = !!sw.controller;
  let waiting = false;

  const tryReload = () => {
    if (!waiting) return;
    if (inUse()) setTimeout(tryReload, 2000);
    else { waiting = false; location.reload(); }
  };
  sw.addEventListener("controllerchange", () => {
    if (!hadController) { hadController = true; return; }
    if (!waiting) { waiting = true; tryReload(); }
  });

  const base = import.meta.env.BASE_URL;
  addEventListener("load", async () => {
    const reg = await sw.register(`${base}sw.js`, { scope: base }).catch(() => null);
    if (!reg) return;
    const check = () => { if (document.visibilityState === "visible" && navigator.onLine) reg.update().catch(() => {}); };
    document.addEventListener("visibilitychange", check);
    setInterval(check, 60 * 60 * 1000);
  });
}

/** Offenes Fenster, laufender Vorgang oder angefangene Eingabe: jetzt nicht neu laden, sonst ginge etwas verloren. */
function inUse() {
  if (document.querySelector(".sheet-backdrop, .lightbox, .busy")) return true;
  if (document.activeElement?.matches("input, textarea, select")) return true;
  return [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input:not([type=date]):not([type=file])")].some((e) => e.value !== "");
}
