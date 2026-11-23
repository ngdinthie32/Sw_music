create schema if not exists app;
create schema if not exists telemetry;
create schema if not exists analytics;
create table app.tracks (
  id uuid primary key default gen_random_uuid(), provider text not null,
  provider_track_id text not null, title text not null, duration_ms integer not null check(duration_ms>0),
  metadata jsonb not null default '{}', fetched_at timestamptz not null default now(),
  unique(provider,provider_track_id)
);
-- owner_id is a verified auth UUID once Supabase Auth is enabled; no password storage here.
create table app.favorites (
  owner_id uuid not null, track_id uuid references app.tracks(id) not null,
  created_at timestamptz not null default now(), primary key(owner_id,track_id)
);
create table app.playlists (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  name text not null check(length(name) between 1 and 120), created_at timestamptz not null default now()
);
create table app.playlist_items (
  id uuid primary key default gen_random_uuid(), playlist_id uuid not null references app.playlists(id) on delete cascade,
  track_id uuid not null references app.tracks(id), created_at timestamptz not null default now()
);
create index playlists_owner on app.playlists(owner_id);
create index playlist_items_playlist on app.playlist_items(playlist_id);
create table telemetry.events (
  event_id uuid primary key, play_id uuid not null, tab_id uuid not null,
  sequence_no integer not null check(sequence_no>0), occurred_at timestamptz not null,
  received_at timestamptz not null default now(), body jsonb not null
);
create index events_play on telemetry.events(play_id,sequence_no);
create index events_received on telemetry.events(received_at,event_id);
-- Default deny: local trusted backend owns access. No browser direct DB access.
alter table app.tracks enable row level security;
alter table app.favorites enable row level security;
alter table app.playlists enable row level security;
alter table app.playlist_items enable row level security;
alter table telemetry.events enable row level security;
revoke all on schema telemetry,analytics from public;
