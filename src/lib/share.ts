// Teilen mit Tierarzt und Hufschmied: direkt übers Teilen-Menü (Fotos + Text) oder als Freigabelink.
import { useEffect, useState } from "react";
import { must, sb, signedUrl } from "./supabase";

export type ShareDays = 1 | 7 | 30;
export type ShareRow = {
  id: string; horse_id: string; title: string; media_paths: string[]; expires_at: string; revoked_at: string | null;
  views: number; last_viewed_at: string | null; created_at: string;
};

/** 32 Zufallsbytes (256 Bit) als base64url: nicht erratbar. */
function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function sha256hex(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Der geheime Teil steht hinter „#“. Er wird so nie an GitHub Pages übertragen und taucht in keinem Server-Log auf. */
export const shareLink = (token: string) => `${location.origin}${import.meta.env.BASE_URL}#freigabe=${token}`;

export async function createShare(p: { horseId: string; title: string; body: string; paths: string[]; days: ShareDays }) {
  const token = newToken();
  const expires_at = new Date(Date.now() + p.days * 86400000).toISOString();
  await must(sb.from("shares").insert({
    horse_id: p.horseId, token_hash: await sha256hex(token), title: p.title.slice(0, 200), body: p.body,
    media_paths: p.paths, expires_at,
  }));
  return { url: shareLink(token), expires_at };
}

export async function revokeShare(id: string) {
  await must(sb.from("shares").update({ revoked_at: new Date().toISOString() }).eq("id", id));
}

/** Lädt die Fotos schon beim Öffnen, denn iOS erlaubt das Teilen-Menü nur direkt nach dem Antippen. */
export function useShareFiles(paths: string[]) {
  const [files, setFiles] = useState<Record<string, File>>({});
  const [error, setError] = useState<string | null>(null);
  const key = paths.join("|");
  useEffect(() => {
    let alive = true;
    setError(null);
    (async () => {
      const out: Record<string, File> = {};
      let i = 0;
      for (const p of paths) {
        i++;
        try {
          const r = await fetch(await signedUrl(p));
          if (!r.ok) throw new Error(String(r.status));
          const blob = await r.blob();
          const ext = (blob.type.split("/")[1] || p.split(".").pop() || "jpg").replace("jpeg", "jpg");
          out[p] = new File([blob], `hufbuch-${String(i).padStart(2, "0")}.${ext}`, { type: blob.type || "image/jpeg" });
        } catch { if (alive) setError("Nicht alle Fotos konnten geladen werden."); }
      }
      if (alive) setFiles(out);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { files, ready: paths.every((p) => files[p]) || !!error, error };
}

export const canShareFiles = (files: File[]) => {
  try { return !!navigator.share && !!navigator.canShare?.({ files }); } catch { return false; }
};

export const waLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

export function loadShares() {
  return must<ShareRow[]>(sb.from("shares").select("id, horse_id, title, media_paths, expires_at, revoked_at, views, last_viewed_at, created_at").order("created_at", { ascending: false }).limit(50));
}
