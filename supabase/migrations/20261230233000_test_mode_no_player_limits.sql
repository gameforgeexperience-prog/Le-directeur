-- Temporary testing support: no player-count floor or ceiling, plus host-only diagnostics.
create or replace function public.join_room(p_code text, p_nickname text) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.rooms;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  select * into v from public.rooms where code = upper(trim(p_code)) for update;
  if v.id is null then raise exception 'Partie introuvable'; end if;
  if exists (select 1 from public.players where room_id = v.id and user_id = auth.uid()) then return v.code; end if;
  if v.status <> 'lobby' then raise exception 'La partie a déjà commencé'; end if;
  if exists (select 1 from public.players where room_id = v.id and lower(nickname) = lower(trim(p_nickname))) then
    raise exception 'Ce pseudo est déjà pris';
  end if;
  insert into public.players (room_id, user_id, nickname) values (v.id, auth.uid(), trim(p_nickname));
  return v.code;
end $$;

create or replace function public.set_ready(p_room uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players; v public.rooms; dir uuid; rid uuid;
begin
  p := private.me(p_room);
  perform private.tick(p_room);
  select * into v from public.rooms where id = p_room;
  if v.status = 'finished' or exists (select 1 from public.rounds
      where room_id = p_room and status in ('setup','active','voting')) then return; end if;
  update public.players set is_ready = p_ready where id = p.id;
  if exists (select 1 from public.players where room_id = p_room and not is_ready) then return; end if;

  select pl.id into dir from public.players pl where pl.room_id = p_room and not exists (
    select 1 from private.round_roles x join public.rounds o on o.id = x.round_id
    where o.room_id = p_room and x.director_player_id = pl.id)
    order by random() limit 1;
  insert into public.rounds (room_id, round_number, elements_limit)
    values (p_room, (select coalesce(max(round_number), 0) + 1 from public.rounds where room_id = p_room),
            v.elements_per_round) returning id into rid;
  insert into private.round_roles (round_id, director_player_id) values (rid, dir);
  if (select count(*) from public.proposals where room_id = p_room and status = 'pending') < v.elements_per_round then
    update public.proposals set status = 'pending' where room_id = p_room and author_player_id is null;
  end if;
  update public.rooms set status = 'in_progress' where id = p_room;
  update public.players set joker_used = false, is_ready = false where room_id = p_room;
end $$;

-- Only the room creator can retrieve this temporary diagnostic payload.
-- It intentionally reveals roles, card authors and votes for testing; normal get_state remains private.
create or replace function public.get_debug_state(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.rooms;
begin
  select * into v from public.rooms where code = upper(trim(p_code));
  if v.id is null then raise exception 'Partie introuvable'; end if;
  if auth.uid() is null or v.host_user_id <> auth.uid() then
    raise exception 'Le diagnostic est réservé au créateur du salon';
  end if;
  return jsonb_build_object(
    'room', jsonb_build_object('id', v.id, 'code', v.code, 'status', v.status, 'cards_per_round', v.elements_per_round),
    'players', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'pseudo', p.nickname, 'ready', p.is_ready, 'joker_used', p.joker_used,
      'score', coalesce((select sum(s.points) from public.score_events s where s.player_id = p.id), 0)
    ) order by p.joined_at), '[]'::jsonb) from public.players p where p.room_id = v.id),
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'number', r.round_number, 'status', r.status,
      'director', (select p.nickname from private.round_roles rr join public.players p on p.id = rr.director_player_id where rr.round_id = r.id),
      'cards', (select coalesce(jsonb_agg(jsonb_build_object(
        'sequence', e.sequence_number, 'type', e.kind, 'content', e.content,
        'author', (select p.nickname from public.players p where p.id = e.author_player_id),
        'targets', (select coalesce(jsonb_agg(p.nickname), '[]'::jsonb) from unnest(e.target_player_ids) tid join public.players p on p.id = tid),
        'active', e.is_active, 'skipped', e.skipped, 'delay_seconds', e.delay_seconds
      ) order by e.sequence_number), '[]'::jsonb) from public.round_elements e where e.round_id = r.id),
      'votes', (select coalesce(jsonb_agg(jsonb_build_object(
        'voter', (select p.nickname from public.players p where p.id = dv.voter_player_id),
        'choice', (select p.nickname from public.players p where p.id = dv.guessed_director_player_id),
        'correct', dv.is_correct, 'points', dv.points_awarded
      )), '[]'::jsonb) from public.director_votes dv where dv.round_id = r.id)
    ) order by r.round_number), '[]'::jsonb) from public.rounds r where r.room_id = v.id),
    'proposals', (select coalesce(jsonb_agg(jsonb_build_object(
      'content', pr.content, 'type', pr.kind, 'author', (select p.nickname from public.players p where p.id = pr.author_player_id),
      'status', pr.status
    ) order by pr.created_at), '[]'::jsonb) from public.proposals pr where pr.room_id = v.id),
    'guesses', (select coalesce(jsonb_agg(jsonb_build_object(
      'card', e.content, 'player', p.nickname, 'answer', a.nickname,
      'correct', ag.is_correct, 'points', ag.points_awarded
    )), '[]'::jsonb) from public.author_guesses ag
      join public.round_elements e on e.id = ag.round_element_id
      join public.players p on p.id = ag.player_id
      join public.players a on a.id = ag.guessed_author_player_id
      join public.rounds r on r.id = e.round_id where r.room_id = v.id)
  );
end $$;

revoke execute on function public.get_debug_state(text) from public, anon;
grant execute on function public.get_debug_state(text) to authenticated;
