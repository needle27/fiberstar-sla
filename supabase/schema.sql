-- Jalankan di Supabase SQL Editor
create table if not exists public.incidents (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- Akses hanya lewat server (service role). Aktifkan RLS tanpa policy
-- sehingga anon key tidak bisa membaca/menulis data.
alter table public.incidents enable row level security;
