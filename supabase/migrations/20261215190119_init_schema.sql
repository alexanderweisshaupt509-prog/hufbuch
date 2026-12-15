-- Hufbuch: Grundschema (so auf Supabase-Projekt "hufbuch" angewendet am 2026-12-15)

create table public.horses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  breed text,
  birth_date date,
  sex text,
  height_cm int,
  weight_kg numeric,
  photo_path text,
  notes text,
  hoof_interval_weeks int not null default 7,
  created_at timestamptz not null default now()
);

create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users on delete cascade,
  name text not null,
  category text not null,
  level int not null default 1,
  prerequisite text,
  criterion text,
  pony_hint text,
  description text,
  sort int default 100,
  created_at timestamptz not null default now()
);

create table public.skill_status (
  horse_id uuid not null references public.horses on delete cascade,
  exercise_id uuid not null references public.exercises on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  status text not null default 'offen' check (status in ('offen','in_arbeit','sicher')),
  since date default current_date,
  primary key (horse_id, exercise_id)
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  title text not null,
  category text,
  start_date date not null default current_date,
  target_date date,
  days_per_week int default 4,
  minutes_per_session int default 20,
  status text not null default 'aktiv' check (status in ('aktiv','erreicht','pausiert','abgebrochen')),
  notes text,
  created_at timestamptz not null default now()
);

create table public.goal_exercises (
  goal_id uuid not null references public.goals on delete cascade,
  exercise_id uuid not null references public.exercises on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  primary key (goal_id, exercise_id)
);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  kind text not null default 'training' check (kind in ('training','notiz')),
  started_at timestamptz not null default now(),
  duration_min int default 0,
  mood int check (mood between 1 and 5),
  note text,
  created_at timestamptz not null default now()
);

create table public.session_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  session_id uuid not null references public.sessions on delete cascade,
  exercise_id uuid not null references public.exercises on delete cascade,
  attempts int,
  successes int,
  rating int check (rating between 1 and 5)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  file_path text not null,
  mime text,
  invoice_date date,
  practice text,
  amount_eur numeric,
  ai_data jsonb,
  status text not null default 'neu' check (status in ('neu','geprueft','duplikat','fehler')),
  created_at timestamptz not null default now()
);

create table public.health_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  date date not null default current_date,
  type text not null default 'tierarzt',
  practice text,
  vet text,
  reason text,
  diagnosis text,
  treatment text,
  medications jsonb default '[]'::jsonb,
  cost_eur numeric,
  next_date date,
  invoice_id uuid references public.invoices on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

create table public.hoof_care (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  date date not null default current_date,
  done_by text not null default 'schmied',
  farrier_name text,
  measures text[] default '{}',
  finding_vl text, finding_vr text, finding_hl text, finding_hr text,
  cost_eur numeric,
  next_date date,
  invoice_id uuid references public.invoices on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

create table public.weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  date date not null default current_date,
  weight_kg numeric,
  girth_cm numeric,
  note text
);

create table public.media (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  path text not null,
  mime text,
  taken_at timestamptz,
  ref_type text,
  ref_id uuid,
  source text not null default 'upload',
  source_id text,
  caption text,
  created_at timestamptz not null default now()
);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  horse_id uuid not null references public.horses on delete cascade,
  kind text not null default 'chat' check (kind in ('chat','analyse')),
  role text not null check (role in ('user','assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  immich_url text,
  immich_api_key text,
  updated_at timestamptz not null default now()
);

-- indexes
create index on public.horses(user_id);
create index on public.exercises(user_id);
create index on public.skill_status(exercise_id);
create index on public.skill_status(user_id);
create index on public.goals(horse_id);
create index on public.goals(user_id);
create index on public.goal_exercises(exercise_id);
create index on public.goal_exercises(user_id);
create index on public.sessions(horse_id, started_at desc);
create index on public.sessions(user_id);
create index on public.session_exercises(session_id);
create index on public.session_exercises(exercise_id);
create index on public.session_exercises(user_id);
create index on public.invoices(horse_id);
create index on public.invoices(user_id);
create index on public.health_records(horse_id, date desc);
create index on public.health_records(user_id);
create index on public.health_records(invoice_id);
create index on public.hoof_care(horse_id, date desc);
create index on public.hoof_care(user_id);
create index on public.hoof_care(invoice_id);
create index on public.weights(horse_id, date desc);
create index on public.weights(user_id);
create index on public.media(horse_id, created_at desc);
create index on public.media(user_id);
create index on public.media(ref_id);
create index on public.ai_messages(horse_id, created_at);
create index on public.ai_messages(user_id);

-- RLS: jede Nutzerin sieht nur ihre eigenen Zeilen
do $$
declare t text;
begin
  foreach t in array array['horses','skill_status','goals','goal_exercises','sessions','session_exercises','invoices','health_records','hoof_care','weights','media','ai_messages','user_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

alter table public.exercises enable row level security;
create policy "read library and own" on public.exercises for select to authenticated using (user_id is null or user_id = (select auth.uid()));
create policy "insert own" on public.exercises for insert to authenticated with check (user_id = (select auth.uid()));
create policy "update own" on public.exercises for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own" on public.exercises for delete to authenticated using (user_id = (select auth.uid()));

-- Storage: privater Bucket, Ordner = user_id
insert into storage.buckets (id, name, public, file_size_limit) values ('media','media', false, 52428800);
create policy "media own select" on storage.objects for select to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media own insert" on storage.objects for insert to authenticated with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media own update" on storage.objects for update to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media own delete" on storage.objects for delete to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
