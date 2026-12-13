-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
create table if not exists sessions (
  id text primary key,
  title text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists files (
  id text primary key,
  name text,
  b64 text not null,
  updated_at timestamptz not null default now()
);
alter table sessions enable row level security;
alter table files enable row level security;
-- Tanpa login: siapa pun yang punya link DAN key bisa baca/tulis. Jaga kerahasiaan link-nya.
drop policy if exists "anon_all_sessions" on sessions;
drop policy if exists "anon_all_files" on files;
create policy "anon_all_sessions" on sessions for all to anon using (true) with check (true);
create policy "anon_all_files" on files for all to anon using (true) with check (true);

-- Hak akses untuk peran anon (wajib di project Supabase baru, kalau tidak muncul error 401 / 42501)
grant usage on schema public to anon;
grant select, insert, update, delete on public.sessions to anon;
grant select, insert, update, delete on public.files to anon;
