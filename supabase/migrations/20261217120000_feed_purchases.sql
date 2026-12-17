-- Käufe von Heu, Stroh, Pellets usw. mit Preisen für die Ausgabenübersicht.
-- horse_id ist optional: leer = für den ganzen Stall bzw. alle Tiere.
create table public.feed_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid references public.horses on delete set null,
  date date not null default current_date,
  item text not null check (item in ('heu','stroh','pellets','heulage','kraftfutter','sonstiges')),
  label text,
  quantity numeric(10,2),
  unit text,
  unit_price_eur numeric(10,2),
  total_eur numeric(10,2) not null check (total_eur >= 0),
  supplier text,
  receipt_path text,
  notes text,
  created_at timestamptz not null default now()
);
create index on public.feed_purchases(user_id, date desc);
create index on public.feed_purchases(horse_id);
alter table public.feed_purchases enable row level security;
create policy "own rows" on public.feed_purchases for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
