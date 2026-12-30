create extension if not exists pgcrypto;

create type public.room_status as enum ('lobby', 'in_progress', 'finished');
create type public.round_status as enum ('setup', 'active', 'voting', 'revealed', 'finished');
create type public.element_kind as enum ('solo', 'duo', 'trio', 'group', 'everyone', 'question');
create type public.intensity_level as enum ('easy', 'medium', 'hot');
create type public.proposal_status as enum ('pending', 'selected', 'used', 'rejected');

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{5,8}$'),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  status public.room_status not null default 'lobby',
  elements_per_round smallint not null default 3 check (elements_per_round in (3,5)),
  max_round_duration_seconds integer not null default 3600 check (max_round_duration_seconds between 300 and 14400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(trim(nickname)) between 1 and 20),
  joined_at timestamptz not null default now(),
  is_ready boolean not null default false,
  joker_used boolean not null default false,
  unique (room_id, user_id),
  unique (room_id, nickname)
);

create table public.rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  round_number integer not null check (round_number > 0),
  status public.round_status not null default 'setup',
  elements_limit smallint not null check (elements_limit in (3,5)),
  started_at timestamptz,
  ends_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (room_id, round_number)
);

create table public.round_elements (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  sequence_number smallint not null check (sequence_number > 0),
  kind public.element_kind not null,
  intensity public.intensity_level not null default 'medium',
  content text not null check (char_length(trim(content)) between 1 and 500),
  target_player_ids uuid[] not null default '{}',
  author_player_id uuid references public.players(id) on delete set null,
  is_active boolean not null default false,
  activated_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (round_id, sequence_number)
);

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  author_player_id uuid not null references public.players(id) on delete cascade,
  kind public.element_kind not null,
  intensity public.intensity_level not null default 'medium',
  content text not null check (char_length(trim(content)) between 1 and 500),
  status public.proposal_status not null default 'pending',
  selected_round_id uuid references public.rounds(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.author_guesses (
  id uuid primary key default gen_random_uuid(),
  round_element_id uuid not null references public.round_elements(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  guessed_author_player_id uuid not null references public.players(id) on delete cascade,
  is_correct boolean,
  points_awarded smallint not null default 0,
  created_at timestamptz not null default now(),
  unique (round_element_id, player_id)
);

create table public.director_votes (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  voter_player_id uuid not null references public.players(id) on delete cascade,
  guessed_director_player_id uuid not null references public.players(id) on delete cascade,
  is_correct boolean,
  points_awarded smallint not null default 0,
  created_at timestamptz not null default now(),
  unique (round_id, voter_player_id)
);

create table public.score_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  round_id uuid references public.rounds(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  points smallint not null,
  reason text not null check (char_length(reason) <= 80),
  created_at timestamptz not null default now()
);

-- Secret role assignments stay outside the exposed public schema.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.round_roles (
  round_id uuid primary key references public.rounds(id) on delete cascade,
  director_player_id uuid not null references public.players(id) on delete cascade,
  assigned_at timestamptz not null default now()
);
revoke all on all tables in schema private from public, anon, authenticated;

-- Start closed: explicit RLS policies and RPCs will be added before gameplay access.
alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.rounds enable row level security;
alter table public.round_elements enable row level security;
alter table public.proposals enable row level security;
alter table public.author_guesses enable row level security;
alter table public.director_votes enable row level security;
alter table public.score_events enable row level security;

create or replace function public.set_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger rooms_set_updated_at before update on public.rooms
for each row execute function public.set_updated_at();

create trigger proposals_set_updated_at before update on public.proposals
for each row execute function public.set_updated_at();

-- Publish only shared, non-secret game state to Realtime.
alter publication supabase_realtime add table public.rooms;
alter publication supabase_realtime add table public.players;
alter publication supabase_realtime add table public.rounds;
alter publication supabase_realtime add table public.round_elements;
