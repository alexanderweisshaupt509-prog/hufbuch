-- KI-Checks für Körperhaltung/Figur und Zähne. Fotos in media mit ref_type 'body_check', caption = Perspektive.
create table public.body_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  kind text not null check (kind in ('haltung','zaehne')),
  date date not null default current_date,
  answers jsonb not null default '{}'::jsonb,
  result jsonb,
  ampel text check (ampel in ('gruen','gelb','rot')),
  status text not null default 'neu' check (status in ('neu','fertig','fehler')),
  created_at timestamptz not null default now()
);
create index on public.body_checks(horse_id, kind, date desc);
create index on public.body_checks(user_id);
alter table public.body_checks enable row level security;
create policy "own rows" on public.body_checks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
