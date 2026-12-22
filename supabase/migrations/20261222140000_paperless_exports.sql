-- In der App hochgeladene Dokumente (Rechnungen, Kaufbelege), die der Homeserver für Paperless abholt.
-- Der Hash erkennt ein Dokument wieder, wenn Paperless es später per Webhook zurückschickt.
create table public.paperless_exports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  file_path text not null unique,
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.paperless_exports(user_id, sha256);
-- Ohne Policy: Zugriff nur über die Edge Function „paperless“ (service_role).
alter table public.paperless_exports enable row level security;
revoke all on public.paperless_exports from anon, authenticated;
grant select, insert, update, delete on public.paperless_exports to service_role;
