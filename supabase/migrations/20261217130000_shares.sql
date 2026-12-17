-- Freigabelinks für Tierarzt und Hufschmied: zeitlich begrenzt, jederzeit beendbar.
-- Gespeichert wird nur der SHA-256-Hash des Links, nie der Link selbst. Wer die Datenbank sieht,
-- kann daraus keinen gültigen Link bauen. Gelesen wird ausschließlich über die Edge Function "freigabe".
create table public.shares (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  title text not null check (length(title) <= 200),
  body text not null check (length(body) <= 20000),
  media_paths text[] not null default '{}' check (cardinality(media_paths) <= 20),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  views int not null default 0,
  last_viewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint shares_max_30_days check (expires_at <= created_at + interval '31 days')
);
create index on public.shares(user_id, created_at desc);
create index on public.shares(horse_id);
alter table public.shares enable row level security;
create policy "own rows" on public.shares for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Aufruf zählen, ohne dass die Edge Function die ganze Zeile neu schreiben muss.
create or replace function public.share_viewed(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.shares set views = views + 1, last_viewed_at = now() where id = p_id;
$$;
revoke all on function public.share_viewed(uuid) from public, anon, authenticated;
grant execute on function public.share_viewed(uuid) to service_role;
