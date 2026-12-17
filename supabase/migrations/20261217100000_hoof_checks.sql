-- KI-Huf-Check: Fotos (in media mit ref_type 'hoof_check', caption = Perspektive),
-- Fragebogen und KI-Ergebnis je Huf.
create table public.hoof_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  hoof text not null check (hoof in ('vl','vr','hl','hr')),
  date date not null default current_date,
  answers jsonb not null default '{}'::jsonb,
  result jsonb,
  ampel text check (ampel in ('gruen','gelb','rot')),
  status text not null default 'neu' check (status in ('neu','fertig','fehler')),
  created_at timestamptz not null default now()
);
create index on public.hoof_checks(horse_id, hoof, date desc);
create index on public.hoof_checks(user_id);
alter table public.hoof_checks enable row level security;
create policy "own rows" on public.hoof_checks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
