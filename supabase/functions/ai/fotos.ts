// Lädt ein App-Foto: frisch aufgenommene liegen noch im Bucket, ältere in Immich.
import { SupabaseClient } from "npm:@supabase/supabase-js@2";

export async function loadPhoto(sb: SupabaseClient, path: string): Promise<Blob | null> {
  const { data: file } = await sb.storage.from("media").download(path);
  if (file) return file;
  try {
    const { data } = await sb.functions.invoke("immich", { body: { action: "links", paths: [path] } });
    const url = data?.links?.[path];
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    return res.ok ? await res.blob() : null;
  } catch (e) {
    console.error("Foto aus Immich", path, e);
    return null;
  }
}
