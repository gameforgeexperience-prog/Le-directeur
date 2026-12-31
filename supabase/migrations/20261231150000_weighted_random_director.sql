-- Weighted random Director selection: recent repeats become less likely, never impossible.
-- A player's weight is reduced for each appearance in the last five rounds.
-- The penalty naturally fades as older rounds leave that window.

create or replace function public.set_ready(p_room uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players; v public.rooms; dir uuid; rid uuid;
begin
  p := private.me(p_room);
  perform private.tick(p_room);
  select * into v from public.rooms where id = p_room;
  -- A previous "finished" status may have been set by the old one-turn-each rule.
  -- New rounds remain possible; Director selection is no longer a rotation.
  if exists (select 1 from public.rounds
      where room_id = p_room and status in ('setup','active','voting')) then return; end if;
  update public.players set is_ready = p_ready where id = p.id;
  if exists (select 1 from public.players where room_id = p_room and not is_ready) then return; end if;

  -- Weighted draw: everyone remains eligible. Each Director appearance in the
  -- previous five rounds reduces that player's weight; the penalty fades with time.
  select pl.id into dir
  from public.players pl
  left join lateral (
    select count(*)::int as recent_count
    from (
      select rr.director_player_id
      from private.round_roles rr
      join public.rounds ro on ro.id = rr.round_id
      where ro.room_id = p_room
      order by ro.round_number desc
      limit 5
    ) recent
    where recent.director_player_id = pl.id
  ) history on true
  where pl.room_id = p_room
  order by power(random(), 1.0 + 1.5 * coalesce(history.recent_count, 0)) desc
  limit 1;

  if dir is null then raise exception 'Impossible de choisir un Directeur'; end if;

  insert into public.rounds (room_id, round_number, elements_limit, status, started_at)
    values (p_room, (select coalesce(max(round_number), 0) + 1 from public.rounds where room_id = p_room),
            v.elements_per_round, 'active', now()) returning id into rid;
  insert into private.round_roles (round_id, director_player_id) values (rid, dir);
  if (select count(*) from public.proposals where room_id = p_room and status = 'pending') < v.elements_per_round then
    update public.proposals set status = 'pending' where room_id = p_room and author_player_id is null;
  end if;
  update public.rooms set status = 'in_progress' where id = p_room;
  update public.players set joker_used = false, is_ready = false where room_id = p_room;
end $$;

-- Do not end the whole game merely because every player has already been Director.
-- That old condition enforced a one-time rotation and conflicts with weighted randomness.
create or replace function private.tick(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rounds; cur public.round_elements; nxt public.round_elements;
  since timestamptz; dir uuid; found boolean;
begin
  perform 1 from public.rooms where id = p_room for update;
  select * into r from public.rounds where room_id = p_room order by round_number desc limit 1;
  if r.id is null then return; end if;

  if r.status = 'active' then
    if exists (select 1 from public.round_elements where round_id = r.id and is_active) then return; end if;
    select * into cur from public.round_elements
      where round_id = r.id and completed_at is not null order by completed_at desc limit 1;
    since := coalesce(cur.guess_ends_at, cur.completed_at, r.started_at);
    if cur.id is not null and now() < since then return; end if;
    select * into nxt from public.round_elements
      where round_id = r.id and activated_at is null
        and now() >= created_at + make_interval(secs => delay_seconds)
      order by created_at + make_interval(secs => delay_seconds), sequence_number limit 1;
    if nxt.id is not null then
      update public.round_elements set is_active = true, activated_at = now() where id = nxt.id;
    elsif (select count(*) from public.round_elements where round_id = r.id and completed_at is not null) >= r.elements_limit
       and now() >= since + interval '60 seconds' then
      update public.rounds set status = 'voting', vote_ends_at = now() + interval '60 seconds' where id = r.id;
    end if;

  elsif r.status = 'voting' then
    if now() < r.vote_ends_at and
       (select count(*) from public.director_votes where round_id = r.id) <
       (select count(*) from public.players where room_id = p_room) then return; end if;
    select director_player_id into dir from private.round_roles where round_id = r.id;

    update public.director_votes set
      is_correct = (guessed_director_player_id = dir),
      points_awarded = case when voter_player_id = dir then 0
                            when guessed_director_player_id = dir then 3 else -1 end
      where round_id = r.id;
    insert into public.score_events (room_id, round_id, player_id, points, reason)
      select p_room, r.id, voter_player_id, points_awarded, 'vote'
      from public.director_votes where round_id = r.id and voter_player_id <> dir;
    select exists (select 1 from public.director_votes
      where round_id = r.id and voter_player_id <> dir and is_correct) into found;
    if not found then
      insert into public.score_events (room_id, round_id, player_id, points, reason)
        values (p_room, r.id, dir, 4, 'directeur');
    end if;

    update public.author_guesses g set
      is_correct = (g.guessed_author_player_id = e.author_player_id),
      points_awarded = case when g.guessed_author_player_id = e.author_player_id
        and g.player_id <> dir and g.player_id <> e.author_player_id then 1 else 0 end
      from public.round_elements e where e.id = g.round_element_id and e.round_id = r.id;
    insert into public.score_events (room_id, round_id, player_id, points, reason)
      select p_room, r.id, g.player_id, g.points_awarded, 'auteur'
      from public.author_guesses g join public.round_elements e on e.id = g.round_element_id
      where e.round_id = r.id and g.points_awarded > 0;

    update public.rounds set status = 'revealed', finished_at = now() where id = r.id;
    update public.players set is_ready = false where room_id = p_room;
  end if;
end $$;
