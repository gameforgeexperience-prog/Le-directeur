-- Latecomers, and test tools limited to rooms flagged as tests.
alter table public.rooms add column is_test boolean not null default false;
alter table public.players alter column user_id drop not null; -- fake players have no account

create table private.impersonation (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade
);
alter table private.impersonation enable row level security;
revoke all on private.impersonation from public, anon, authenticated;

-- In a test room the creator may act as any player; every game function then follows.
create or replace function private.me(p_room uuid) returns public.players
language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select pl.* into p from private.impersonation i
    join public.players pl on pl.id = i.player_id
    join public.rooms r on r.id = i.room_id
    where i.room_id = p_room and r.is_test and r.host_user_id = auth.uid();
  if p.id is null then
    select * into p from public.players where room_id = p_room and user_id = auth.uid();
  end if;
  if p.id is null then raise exception 'Tu n''es pas dans cette partie'; end if;
  return p;
end $$;

create or replace function public.join_room(p_code text, p_nickname text) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.rooms;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  select * into v from public.rooms where code = upper(trim(p_code)) for update;
  if v.id is null then raise exception 'Partie introuvable'; end if;
  if exists (select 1 from public.players where room_id = v.id and user_id = auth.uid()) then return v.code; end if;
  if v.status = 'finished' then raise exception 'La soirée est terminée'; end if;
  if exists (select 1 from public.players where room_id = v.id and lower(nickname) = lower(trim(p_nickname))) then
    raise exception 'Ce pseudo est déjà pris';
  end if;
  insert into public.players (room_id, user_id, nickname) values (v.id, auth.uid(), trim(p_nickname));
  return v.code;
end $$;

create function private.test_room(p_room uuid) returns public.rooms
language plpgsql security definer set search_path = '' as $$
declare v public.rooms;
begin
  select * into v from public.rooms where id = p_room for update;
  if v.id is null or auth.uid() is null or v.host_user_id <> auth.uid() or not v.is_test then
    raise exception 'Réservé au créateur d''une partie de test';
  end if;
  return v;
end $$;

-- Only before the first round, so a real game can never be switched to test.
create function public.test_enable(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.rooms set is_test = true
    where id = p_room and host_user_id = auth.uid() and status = 'lobby';
  if not found then raise exception 'Crée une nouvelle partie pour la mettre en test'; end if;
end $$;

create function public.test_add_player(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare n int := 1;
begin
  perform private.test_room(p_room);
  while exists (select 1 from public.players where room_id = p_room and nickname = 'Test ' || n) loop n := n + 1; end loop;
  insert into public.players (room_id, nickname) values (p_room, 'Test ' || n);
end $$;

create function public.test_play_as(p_room uuid, p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.test_room(p_room);
  if not exists (select 1 from public.players where id = p_player and room_id = p_room) then
    raise exception 'Joueur inconnu';
  end if;
  insert into private.impersonation (room_id, player_id) values (p_room, p_player)
    on conflict (room_id) do update set player_id = excluded.player_id;
end $$;

-- p_what: 'bots' (fake players do what is expected), 'skip' (end the current wait), 'finish' (validate the card).
create function public.test_action(p_room uuid, p_what text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rounds;
begin
  perform private.test_room(p_room);
  perform private.tick(p_room);
  select * into r from public.rounds where room_id = p_room order by round_number desc limit 1;

  if p_what = 'bots' then
    if r.id is null or r.status = 'revealed' then
      update public.players set is_ready = true where room_id = p_room and user_id is null;
    elsif r.status = 'active' and exists (select 1 from public.round_elements where round_id = r.id and guess_ends_at > now()) then
      insert into public.author_guesses (round_element_id, player_id, guessed_author_player_id)
        select e.id, p.id, (select id from public.players where room_id = p_room and id <> p.id order by random() limit 1)
        from public.round_elements e join public.players p on p.room_id = p_room and p.user_id is null
        where e.round_id = r.id and e.guess_ends_at > now()
          and (select count(*) from public.players where room_id = p_room) > 1
        on conflict (round_element_id, player_id) do nothing;
    elsif r.status = 'active' then
      insert into public.proposals (room_id, author_player_id, kind, content, target_player_ids)
        select p_room, p.id, 'solo', 'Carte de ' || p.nickname || ' n°' || (1 + (select count(*) from public.proposals where author_player_id = p.id)),
          case when random() < 0.5 then '{}'::uuid[] else
            array[(select id from public.players where room_id = p_room order by random() limit 1)] end
        from public.players p where p.room_id = p_room and p.user_id is null;
    elsif r.status = 'voting' then
      insert into public.director_votes (round_id, voter_player_id, guessed_director_player_id)
        select r.id, p.id, o.id from public.players p
        cross join lateral (select id from public.players where room_id = p_room and id <> p.id order by random() limit 1) o
        where p.room_id = p_room and p.user_id is null
        on conflict (round_id, voter_player_id) do nothing;
    end if;
  elsif p_what = 'skip' then
    update public.rounds set started_at = started_at - interval '2 hours', vote_ends_at = vote_ends_at - interval '2 hours' where id = r.id;
    update public.round_elements set created_at = created_at - interval '2 hours',
      completed_at = completed_at - interval '2 hours', guess_ends_at = guess_ends_at - interval '2 hours'
      where round_id = r.id;
  elsif p_what = 'finish' then
    update public.round_elements set is_active = false, completed_at = now(),
      guess_ends_at = case when author_player_id is null then null else now() + interval '30 seconds' end
      where round_id = r.id and is_active;
  end if;
  perform private.tick(p_room);
end $$;

-- get_state gains a 'test' flag so everyone can see when a room is a test.
alter function public.get_state(text) set schema private;
create function public.get_state(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb;
begin
  s := private.get_state(p_code);
  return s || jsonb_build_object('test', (select is_test from public.rooms where code = upper(p_code)));
end $$;

-- Diagnostics reveal every secret: test rooms only.
alter function public.get_debug_state(text) set schema private;
create function public.get_debug_state(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.test_room((select id from public.rooms where code = upper(trim(p_code))));
  return private.get_debug_state(p_code);
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.get_state(text), public.get_debug_state(text), public.test_enable(uuid),
  public.test_add_player(uuid), public.test_play_as(uuid, uuid), public.test_action(uuid, text) from public, anon;
grant execute on function public.get_state(text), public.get_debug_state(text), public.test_enable(uuid),
  public.test_add_player(uuid), public.test_play_as(uuid, uuid), public.test_action(uuid, text) to authenticated;
