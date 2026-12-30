-- The author aims the card; the Director sends cards one by one during the round.
alter table public.proposals add column target_player_ids uuid[] not null default '{}';

drop function public.launch_round(uuid, jsonb);
drop function public.add_card(uuid, text, text);

create function public.add_card(p_room uuid, p_kind text, p_content text, p_targets uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  p := private.me(p_room);
  if (select count(*) from public.proposals where author_player_id = p.id) >= 40 then
    raise exception 'Tu as déjà écrit beaucoup de cartes';
  end if;
  if exists (select 1 from unnest(p_targets) t where not exists
      (select 1 from public.players where id = t and room_id = p_room)) then
    raise exception 'Joueur inconnu';
  end if;
  insert into public.proposals (room_id, author_player_id, kind, content, target_player_ids)
    values (p_room, p.id, p_kind::public.element_kind, trim(p_content), coalesce(p_targets, '{}'));
end $$;

-- p_delay in seconds; null = hidden random delay of 30 to 120 s.
create function public.send_card(p_room uuid, p_card uuid, p_delay int) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rounds; pr public.proposals; n int;
begin
  p := private.me(p_room);
  perform private.tick(p_room);
  select * into r from public.rounds where room_id = p_room order by round_number desc limit 1;
  if r.status is distinct from 'active' or not exists (select 1 from private.round_roles
      where round_id = r.id and director_player_id = p.id) then raise exception 'Action impossible'; end if;
  select count(*) into n from public.round_elements where round_id = r.id;
  if n >= r.elements_limit then raise exception 'Toutes les cartes de la manche sont envoyées'; end if;
  select * into pr from public.proposals where id = p_card and room_id = p_room and status = 'pending';
  if pr.id is null then raise exception 'Carte indisponible'; end if;
  insert into public.round_elements (round_id, sequence_number, kind, intensity, content,
      target_player_ids, author_player_id, delay_seconds)
    values (r.id, n + 1, pr.kind, pr.intensity, pr.content, pr.target_player_ids, pr.author_player_id,
      coalesce(p_delay, 30 + floor(random() * 91)::int));
  update public.proposals set status = 'used', selected_round_id = r.id where id = pr.id;
  if not exists (select 1 from public.proposals where room_id = p_room and status = 'pending') then
    update public.proposals set status = 'pending' where room_id = p_room and author_player_id is null;
  end if;
  perform private.tick(p_room);
end $$;

create or replace function private.tick(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rounds; cur public.round_elements; nxt public.round_elements;
  since timestamptz; dir uuid; found boolean;
begin
  perform 1 from public.rooms where id = p_room for update;
  select * into r from public.rounds where room_id = p_room order by round_number desc limit 1;
  if r.id is null then return; end if;

  if r.status = 'active' then
    -- A card that is not done pauses the game.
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
    -- One correct innocent vote is enough to unmask the Director.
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
    if not exists (select 1 from public.players p where p.room_id = p_room and not exists (
        select 1 from private.round_roles x join public.rounds o on o.id = x.round_id
        where o.room_id = p_room and x.director_player_id = p.id)) then
      update public.rooms set status = 'finished' where id = p_room;
    end if;
  end if;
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

create or replace function public.finish_card(p_room uuid, p_card uuid, p_skip boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players; e public.round_elements;
begin
  p := private.me(p_room);
  perform private.tick(p_room);
  select el.* into e from public.round_elements el join public.rounds r on r.id = el.round_id
    where el.id = p_card and r.room_id = p_room and el.is_active;
  if e.id is null then return; end if;
  if cardinality(e.target_player_ids) > 0 and not p.id = any(e.target_player_ids) then
    raise exception 'Ce n''est pas ta carte';
  end if;
  if p_skip then
    -- The joker is for a card aimed at you; group cards need no joker.
    if cardinality(e.target_player_ids) <> 1 or p.joker_used then raise exception 'Joker indisponible'; end if;
    update public.players set joker_used = true where id = p.id;
  end if;
  update public.round_elements set is_active = false, completed_at = now(), skipped = p_skip,
    guess_ends_at = case when p_skip or author_player_id is null then null else now() + interval '30 seconds' end
    where id = e.id;
end $$;

-- Only returns what the caller may see: never card authors, never another player's role.
create or replace function public.get_state(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.rooms; p public.players; r public.rounds; dir uuid; cur public.round_elements; g public.round_elements;
begin
  select * into v from public.rooms where code = upper(p_code);
  if v.id is null then raise exception 'Partie introuvable'; end if;
  p := private.me(v.id);
  perform private.tick(v.id);
  select * into v from public.rooms where id = v.id;
  select * into p from public.players where id = p.id;
  select * into r from public.rounds where room_id = v.id order by round_number desc limit 1;
  select director_player_id into dir from private.round_roles where round_id = r.id;
  select * into cur from public.round_elements where round_id = r.id and is_active;
  select * into g from public.round_elements where round_id = r.id and guess_ends_at > now();

  return jsonb_build_object(
    'now', now(),
    'me', jsonb_build_object('id', p.id, 'name', p.nickname, 'ready', p.is_ready, 'joker_used', p.joker_used),
    'room', jsonb_build_object('id', v.id, 'code', v.code, 'status', v.status, 'count', v.elements_per_round),
    'players', (select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.nickname, 'ready', x.is_ready,
        'score', coalesce((select sum(points) from public.score_events s where s.player_id = x.id), 0))
        order by x.joined_at, x.nickname) from public.players x where x.room_id = v.id),
    'my_cards', (select coalesce(jsonb_agg(content order by created_at desc), '[]') from public.proposals
        where author_player_id = p.id and status = 'pending'),
    'round', case when r.id is null then null else jsonb_build_object('number', r.round_number,
        'status', r.status, 'limit', r.elements_limit, 'vote_ends_at', r.vote_ends_at) end,
    'role', case when r.id is null then null when dir = p.id then 'director' else 'innocent' end,
    'pool', case when r.status = 'active' and dir = p.id then
        (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'content', content,
           'targets', target_player_ids) order by md5(id::text)), '[]')
         from public.proposals where room_id = v.id and status = 'pending') end,
    'sent', case when dir = p.id then jsonb_build_object(
        'count', (select count(*) from public.round_elements where round_id = r.id),
        'waiting', (select coalesce(jsonb_agg(content order by sequence_number), '[]') from public.round_elements
                    where round_id = r.id and activated_at is null)) end,
    'card', case when cur.id is null then null else jsonb_build_object('id', cur.id, 'kind', cur.kind,
        'content', cur.content, 'targets', cur.target_player_ids) end,
    'guess', case when g.id is null then null else jsonb_build_object('id', g.id, 'content', g.content,
        'ends_at', g.guess_ends_at, 'answered', exists (select 1 from public.author_guesses
          where round_element_id = g.id and player_id = p.id)) end,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('content', content, 'skipped', skipped)
        order by completed_at desc), '[]') from public.round_elements
        where round_id = r.id and completed_at is not null),
    'vote', case when r.status = 'voting' then jsonb_build_object(
        'mine', (select guessed_director_player_id from public.director_votes where round_id = r.id and voter_player_id = p.id),
        'count', (select count(*) from public.director_votes where round_id = r.id)) end,
    'reveal', case when r.status = 'revealed' then jsonb_build_object(
        'director', dir,
        'found', exists (select 1 from public.director_votes where round_id = r.id and voter_player_id <> dir and is_correct),
        'points', (select coalesce(jsonb_object_agg(player_id, total), '{}') from
          (select player_id, sum(points) total from public.score_events where round_id = r.id group by player_id) t)) end
  );
end $$;

revoke execute on function public.add_card(uuid, text, text, uuid[]), public.send_card(uuid, uuid, int) from public, anon;
grant execute on function public.add_card(uuid, text, text, uuid[]), public.send_card(uuid, uuid, int) to authenticated;

-- Rounds that were waiting for the old "launch" button start now.
update public.rounds set status = 'active', started_at = now() where status = 'setup';
