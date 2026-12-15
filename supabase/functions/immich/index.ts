// Hufbuch – Proxy zu Immich. Immich erlaubt keine Browser-Aufrufe von fremden Seiten (CORS),
// deshalb laufen alle Aufrufe über diese Funktion. Adresse und API-Key stehen pro Nutzerin in user_settings.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

type Immich = { url: string; key: string };

async function settings(sb: SupabaseClient, userId: string): Promise<Immich> {
  const { data } = await sb.from("user_settings").select("immich_url, immich_api_key").eq("user_id", userId).maybeSingle();
  if (!data?.immich_url || !data?.immich_api_key) throw new Error("Immich ist noch nicht eingerichtet (Einstellungen).");
  return { url: data.immich_url.replace(/\/+$/, ""), key: data.immich_api_key };
}

async function call(im: Immich, path: string, init: RequestInit = {}) {
  const res = await fetch(im.url + "/api" + path, {
    ...init,
    headers: { "x-api-key": im.key, Accept: "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Immich antwortet mit ${res.status} auf ${path}`);
  return res;
}

// deno-lint-ignore no-explicit-any
function slim(a: any) {
  return {
    id: a.id,
    type: a.type,
    taken: a.localDateTime ?? a.fileCreatedAt,
    name: a.originalFileName,
    favorite: a.isFavorite,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: "Nicht angemeldet" }, 401);
    const body = await req.json();
    const im = await settings(sb, user.id);

    switch (body.action) {
      case "test": {
        const me = await (await call(im, "/users/me")).json();
        return json({ ok: true, name: me.name ?? me.email });
      }
      case "albums": {
        const albums = await (await call(im, "/albums")).json();
        // deno-lint-ignore no-explicit-any
        return json(albums.map((a: any) => ({ id: a.id, name: a.albumName, count: a.assetCount, cover: a.albumThumbnailAssetId })));
      }
      case "list": {
        const payload: Record<string, unknown> = {
          page: body.page ?? 1,
          size: Math.min(body.size ?? 60, 200),
          type: "IMAGE",
          order: "desc",
        };
        if (body.takenAfter) payload.takenAfter = body.takenAfter;
        if (body.takenBefore) payload.takenBefore = body.takenBefore;
        if (body.favorite) payload.isFavorite = true;
        if (body.albumId) payload.albumIds = [body.albumId];
        const res = await (await call(im, "/search/metadata", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })).json();
        return json({ items: (res.assets?.items ?? []).map(slim), nextPage: res.assets?.nextPage ?? null });
      }
      case "thumb": {
        const res = await call(im, `/assets/${encodeURIComponent(body.id)}/thumbnail?size=thumbnail`, { headers: { Accept: "image/*" } });
        return new Response(res.body, {
          headers: { ...cors, "Content-Type": res.headers.get("Content-Type") ?? "image/webp", "Cache-Control": "private, max-age=86400" },
        });
      }
      case "import": {
        const ids: string[] = (body.ids ?? []).slice(0, 30);
        const created = [];
        for (const id of ids) {
          const info = await (await call(im, `/assets/${encodeURIComponent(id)}`)).json();
          // "preview" ist ein JPEG in guter Größe (ca. 1440 px) und funktioniert auch bei HEIC-Originalen.
          const img = await call(im, `/assets/${encodeURIComponent(id)}/thumbnail?size=preview`, { headers: { Accept: "image/*" } });
          const mime = img.headers.get("Content-Type") ?? "image/jpeg";
          const ext = mime.includes("webp") ? "webp" : "jpg";
          const path = `${user.id}/immich/${id}.${ext}`;
          const up = await sb.storage.from("media").upload(path, await img.arrayBuffer(), { contentType: mime, upsert: true });
          if (up.error) throw new Error("Speichern fehlgeschlagen: " + up.error.message);
          const { data, error } = await sb.from("media").insert({
            horse_id: body.horse_id,
            path,
            mime,
            taken_at: info.localDateTime ?? info.fileCreatedAt ?? null,
            ref_type: body.ref_type ?? null,
            ref_id: body.ref_id ?? null,
            source: "immich",
            source_id: id,
          }).select().single();
          if (error) throw new Error(error.message);
          created.push(data);
        }
        return json({ created });
      }
      default:
        return json({ error: "Unbekannte Aktion" }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
