-- FiberStar SLA storage (Supabase Postgres as database only; no Supabase Auth).
-- Apply in staging/preview before production. Safe to run once; uses IF NOT EXISTS.
-- Keep this schema private: do not expose tables via public PostgREST policies.

create table if not exists areas (
  namespace text not null default 'production',
  id text not null,
  code text not null,
  name text not null,
  active boolean not null default true,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (namespace, id)
);
create unique index if not exists areas_namespace_code_idx on areas (namespace, lower(code));

create table if not exists users (
  namespace text not null default 'production',
  id text not null,
  username text not null,
  name text not null,
  role text not null check (role in ('PIC_AREA', 'LEADER_AREA', 'SUPER_ADMIN')),
  area_ids jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  must_set_password boolean not null default false,
  password_hash text not null default '',
  session_version integer not null default 0,
  last_seen_at bigint,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (namespace, id)
);
alter table users add column if not exists last_seen_at bigint;
create unique index if not exists users_namespace_username_idx on users (namespace, lower(username));
create index if not exists users_namespace_active_idx on users (namespace, active);
create index if not exists users_namespace_role_idx on users (namespace, role);

create table if not exists teams (
  namespace text not null default 'production',
  id text not null,
  code text not null,
  name text not null default '',
  members text not null default '',
  area text not null default '',
  area_id text,
  is_active boolean not null default true,
  created_at bigint not null,
  updated_at bigint not null,
  primary key (namespace, id),
  foreign key (namespace, area_id) references areas(namespace, id)
);
create index if not exists teams_namespace_code_idx on teams (namespace, lower(code));
create index if not exists teams_namespace_area_id_idx on teams (namespace, area_id);
create unique index if not exists teams_namespace_area_code_uidx on teams (namespace, area_id, lower(code)) where area_id is not null;

create table if not exists incidents (
  namespace text not null default 'production',
  id text not null,
  area_id text,
  created_by_id text,
  created_by_name text,
  updated_by_id text,
  updated_by_name text,
  kind text not null,
  title text not null default '',
  ticket text not null default '',
  secondary_ticket text not null default '',
  crt text not null default '',
  location text not null default '',
  address text not null default '',
  device text not null default '',
  port_pon text not null default '',
  impact integer not null default 0,
  pic text not null default '',
  tim text not null default '',
  contact text not null default '',
  opened_at bigint not null,
  target_at bigint,
  resolved_at bigint,
  sla_hours double precision not null,
  raw_text text not null default '',
  source text not null default '',
  is_resolved boolean not null default false,
  is_archived boolean not null default false,
  archived_at bigint,
  restored_at bigint,
  is_paused boolean not null default false,
  pause_started_at bigint,
  paused_seconds double precision not null default 0,
  total_paused_seconds double precision not null default 0,
  hold_reason text not null default '',
  hold_count integer not null default 0,
  hold_history jsonb not null default '[]'::jsonb,
  complaints jsonb not null default '[]'::jsonb,
  action_items jsonb not null default '[]'::jsonb,
  notes text not null default '',
  status text not null default '',
  fiber_node text not null default '',
  distribution_point text not null default '',
  olts jsonb not null default '[]'::jsonb,
  problem_detail text not null default '',
  coordinate text not null default '',
  capacity text not null default '',
  open_time_source text not null default '',
  identitas text not null default '',
  area text not null default '',
  daerah text not null default '',
  kategori text not null default '',
  incident_ticket text not null default '',
  ttr_customer bigint,
  reopened_count integer not null default 0,
  reopened_at bigint,
  version integer not null default 0,
  updated_at bigint not null,
  ingested_at bigint not null,
  activity jsonb not null default '[]'::jsonb,
  primary key (namespace, id)
);
create index if not exists incidents_namespace_area_id_idx on incidents (namespace, area_id);
create index if not exists incidents_namespace_opened_at_idx on incidents (namespace, opened_at desc);
create index if not exists incidents_namespace_updated_at_idx on incidents (namespace, updated_at desc);
create index if not exists incidents_namespace_archived_idx on incidents (namespace, is_archived);
create index if not exists incidents_namespace_tim_idx on incidents (namespace, lower(tim));

-- Login throttling state. Rows are small and cleaned opportunistically by the app.
create table if not exists login_attempts (
  namespace text not null default 'production',
  ip text not null,
  fail_count integer not null default 0,
  first_failed_at bigint not null,
  blocked_until bigint not null,
  updated_at bigint not null,
  primary key (namespace, ip)
);
create index if not exists login_attempts_namespace_blocked_until_idx on login_attempts (namespace, blocked_until);

-- Defense in depth: keep tables out of Supabase public PostgREST API.
-- Direct Postgres connections (DATABASE_URL) should use a role that owns tables or has explicit grants.
do $$
begin
  execute 'alter table areas enable row level security';
  execute 'alter table users enable row level security';
  execute 'alter table teams enable row level security';
  execute 'alter table incidents enable row level security';
  execute 'alter table login_attempts enable row level security';
exception when others then null;
end $$;

do $$
begin
  execute 'revoke all on table areas, users, teams, incidents, login_attempts from anon, authenticated';
exception when others then null;
end $$;
