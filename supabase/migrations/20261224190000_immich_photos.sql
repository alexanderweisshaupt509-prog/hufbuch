-- Fotos, die aus dem Storage-Bucket "media" nach Immich umgezogen sind. "path" bleibt der Schlüssel,
-- unter dem die App ein Foto kennt (media.path, shares.media_paths), hier steht das zugehörige Immich-Foto.
create table public.immich_photos (
  path text primary key,
  user_id uuid not null references auth.users on delete cascade,
  asset_id uuid not null,
  -- false: Das Foto lag schon vorher in Immich. Dann wird es dort beim Löschen in der App nicht angefasst.
  owned boolean not null default true,
  -- leer, solange die Kopie im Bucket noch nicht entfernt ist
  moved_at timestamptz,
  -- gesetzt, wenn das Foto in der App gelöscht wurde, Immich aber gerade nicht erreichbar war
  delete_requested_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.immich_photos(user_id);
create index on public.immich_photos(asset_id);
alter table public.immich_photos enable row level security;
-- Nur lesen. Geschrieben wird ausschließlich von der Edge Function "immich": Könnte die App hier selbst
-- eintragen, ließe sich über eine fremde asset_id jedes beliebige Foto aus Immich abrufen.
create policy "own rows" on public.immich_photos for select to authenticated
  using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.immich_photos from anon, authenticated;
grant select on public.immich_photos to authenticated;
grant all on public.immich_photos to service_role;

-- Fotos, die noch nach Immich umziehen müssen, älteste zuerst.
create or replace function public.immich_waiting(p_user uuid, p_limit int)
returns table (path text, mime text, taken_at timestamptz, ref_type text, caption text, horse text, total bigint)
language sql stable set search_path = '' as $$
  select m.path, m.mime, coalesce(m.taken_at, m.created_at), m.ref_type, m.caption, h.name, count(*) over ()
  from public.media m
  join public.horses h on h.id = m.horse_id
  where m.user_id = p_user
    and m.path like p_user::text || '/%'
    and coalesce(m.mime, 'image/jpeg') like 'image/%'
    and not exists (select 1 from public.immich_photos i where i.path = m.path)
    and exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = m.path)
  order by m.created_at
  limit p_limit;
$$;
revoke all on function public.immich_waiting(uuid, int) from public, anon, authenticated;
grant execute on function public.immich_waiting(uuid, int) to service_role;
