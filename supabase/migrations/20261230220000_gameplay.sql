-- Gameplay. Tables stay closed by RLS: the browser only talks to these functions.

alter table public.proposals alter column author_player_id drop not null;
alter table public.round_elements
  add column delay_seconds integer not null default 120 check (delay_seconds between 0 and 3600),
  add column skipped boolean not null default false,
  add column guess_ends_at timestamptz;
alter table public.rounds add column vote_ends_at timestamptz;

-- Advances timers. Called on every read, so no cron job is needed.
create function private.tick(p_room uuid) returns void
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
      where round_id = r.id and completed_at is not null order by sequence_number desc limit 1;
    since := coalesce(cur.guess_ends_at, cur.completed_at, r.started_at);
    if now() < since then return; end if;
    select * into nxt from public.round_elements
      where round_id = r.id and activated_at is null order by sequence_number limit 1;
    if nxt.id is not null then
      if now() >= since + make_interval(secs => nxt.delay_seconds) then
        update public.round_elements set is_active = true, activated_at = now() where id = nxt.id;
      end if;
    elsif now() >= since + interval '60 seconds' then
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

create function private.me(p_room uuid) returns public.players
language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where room_id = p_room and user_id = auth.uid();
  if p.id is null then raise exception 'Tu n''es pas dans cette partie'; end if;
  return p;
end $$;

create function public.create_room(p_nickname text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_room uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  loop
    v_code := upper(substr(md5(gen_random_uuid()::text), 1, 5));
    exit when not exists (select 1 from public.rooms where code = v_code);
  end loop;
  insert into public.rooms (code, host_user_id) values (v_code, auth.uid()) returning id into v_room;
  insert into public.players (room_id, user_id, nickname) values (v_room, auth.uid(), trim(p_nickname));
  -- Starter cards (no author, so no author guess).
  insert into public.proposals (room_id, kind, content)
  select v_room, k::public.element_kind, c from (values
    ('solo', 'Fais deviner un animal sans parler'),
    ('solo', 'Imite quelqu''un autour de la table jusqu''à ce qu''on trouve qui'),
    ('everyone', 'Photo de groupe où personne ne sourit'),
    ('everyone', 'Parlez avec un accent différent pendant 3 minutes'),
    ('everyone', 'Trinquez tous ensemble en inventant un discours'),
    ('question', 'Ta pire anecdote de vacances ?'),
    ('question', 'Quel est ton red flag ?'),
    ('question', 'La dernière chose que tu as cherchée sur ton téléphone ?'),
    ('question', 'Réponds sans dire « oui » ni « non » pendant 2 minutes'),
    ('solo', 'Fais un compliment sincère à chaque personne')
  ) s(k, c);
  return v_code;
end $$;

create function public.join_room(p_code text, p_nickname text) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.rooms;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  select * into v from public.rooms where code = upper(trim(p_code)) for update;
  if v.id is null then raise exception 'Partie introuvable'; end if;
  if exists (select 1 from public.players where room_id = v.id and user_id = auth.uid()) then return v.code; end if;
  if v.status <> 'lobby' then raise exception 'La partie a déjà commencé'; end if;
  if (select count(*) from public.players where room_id = v.id) >= 8 then raise exception 'Partie complète (8 joueurs)'; end if;
  if exists (select 1 from public.players where room_id = v.id and lower(nickname) = lower(trim(p_nickname))) then
    raise exception 'Ce pseudo est déjà pris';
  end if;
  insert into public.players (room_id, user_id, nickname) values (v.id, auth.uid(), trim(p_nickname));
  return v.code;
end $$;

create function public.set_count(p_room uuid, p_count int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.me(p_room);
  perform private.tick(p_room);
  if exists (select 1 from public.rounds where room_id = p_room and status in ('setup','active','voting')) then
    raise exception 'Seulement entre deux manches';
  end if;
  update public.rooms set elements_per_round = p_count where id = p_room;
  update public.players set is_ready = false where room_id = p_room;
end $$;

create function public.set_ready(p_room uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players; v public.rooms; dir uuid; rid uuid;
begin
  p := private.me(p_room);
  perform private.tick(p_room);
  select * into v from public.rooms where id = p_room;
  if v.status = 'finished' or exists (select 1 from public.rounds
      where room_id = p_room and status in ('setup','active','voting')) then return; end if;
  update public.players set is_ready = p_ready where id = p.id;
  if (select count(*) from public.players where room_id = p_room) < 5
     or exists (select 1 from public.players where room_id = p_room and not is_ready) then return; end if;

  select pl.id into dir from public.players pl where pl.room_id = p_room and not exists (
    select 1 from private.round_roles x join public.rounds o on o.id = x.round_id
    where o.room_id = p_room and x.director_player_id = pl.id)
    order by random() limit 1;
  insert into public.rounds (room_id, round_number, elements_limit)
    values (p_room, (select coalesce(max(round_number), 0) + 1 from public.rounds where room_id = p_room),
            v.elements_per_round) returning id into rid;
  insert into private.round_roles (round_id, director_player_id) values (rid, dir);
  -- Reuse starter cards if the pool runs low.
  if (select count(*) from public.proposals where room_id = p_room and status = 'pending') < v.elements_per_round then
    update public.proposals set status = 'pending' where room_id = p_room and author_player_id is null;
  end if;
  update public.rooms set status = 'in_progress' where id = p_room;
  update public.players set joker_used = false, is_ready = false where room_id = p_room;
end $$;

create function public.add_card(p_room uuid, p_kind text, p_content text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  p := private.me(p_room);
  if (select count(*) from public.proposals where author_player_id = p.id) >= 40 then
    raise exception 'Tu as déjà écrit beaucoup de cartes';
  end if;
  insert into public.proposals (room_id, author_player_id, kind, content)
    values (p_room, p.id, p_kind::public.element_kind, trim(p_content));
end $$;

-- p_cards: [{"id": card, "target": player or null, "delay": seconds}]
create function public.launch_round(p_room uuid, p_cards jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rounds; c jsonb; n int := 0; pr public.proposals; tgt uuid;
begin
  p := private.me(p_room);
  perform private.tick(p_room);
  select * into r from public.rounds where room_id = p_room order by round_number desc limit 1;
  if r.status is distinct from 'setup' or not exists (select 1 from private.round_roles
      where round_id = r.id and director_player_id = p.id) then raise exception 'Action impossible'; end if;
  if jsonb_array_length(p_cards) <> r.elements_limit then
    raise exception 'Il faut % cartes', r.elements_limit;
  end if;
  for c in select * from jsonb_array_elements(p_cards) loop
    n := n + 1;
    select * into pr from public.proposals
      where id = (c->>'id')::uuid and room_id = p_room and status = 'pending';
    if pr.id is null then raise exception 'Carte indisponible'; end if;
    tgt := nullif(c->>'target', '')::uuid;
    if tgt is not null and not exists (select 1 from public.players where id = tgt and room_id = p_room) then
      raise exception 'Joueur inconnu';
    end if;
    insert into public.round_elements (round_id, sequence_number, kind, intensity, content,
        target_player_ids, author_player_id, delay_seconds)
      values (r.id, n, pr.kind, pr.intensity, pr.content,
        case when tgt is null then '{}'::uuid[] else array[tgt] end, pr.author_player_id,
        (c->>'delay')::int);
    update public.proposals set status = 'used', selected_round_id = r.id where id = pr.id;
  end loop;
  update public.rounds set status = 'active', started_at = now() where id = r.id;
end $$;

create function public.finish_card(p_room uuid, p_card uuid, p_skip boolean) returns void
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
    if cardinality(e.target_player_ids) = 0 or p.joker_used then raise exception 'Joker indisponible'; end if;
    update public.players set joker_used = true where id = p.id;
  end if;
  update public.round_elements set is_active = false, completed_at = now(), skipped = p_skip,
    guess_ends_at = case when p_skip or author_player_id is null then null else now() + interval '30 seconds' end
    where id = e.id;
end $$;

create function public.guess_author(p_room uuid, p_card uuid, p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  p := private.me(p_room);
  if not exists (select 1 from public.round_elements el join public.rounds r on r.id = el.round_id
      where el.id = p_card and r.room_id = p_room and el.guess_ends_at > now())
     or not exists (select 1 from public.players where id = p_player and room_id = p_room) then
    raise exception 'Devinette terminée';
  end if;
  -- Everyone may answer; ineligible answers simply score nothing.
  insert into public.author_guesses (round_element_id, player_id, guessed_author_player_id)
    values (p_card, p.id, p_player) on conflict (round_element_id, player_id) do nothing;
end $$;

create function public.vote_director(p_room uuid, p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rounds;
begin
  p := private.me(p_room);
  perform private.tick(p_room);
  select * into r from public.rounds where room_id = p_room order by round_number desc limit 1;
  if r.status is distinct from 'voting' or p_player = p.id
     or not exists (select 1 from public.players where id = p_player and room_id = p_room) then
    raise exception 'Vote impossible';
  end if;
  insert into public.director_votes (round_id, voter_player_id, guessed_director_player_id)
    values (r.id, p.id, p_player) on conflict (round_id, voter_player_id) do nothing;
  perform private.tick(p_room);
end $$;

-- Only returns what the caller may see: never card authors, never another player's role.
create function public.get_state(p_code text) returns jsonb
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
    'pool', case when r.status = 'setup' and dir = p.id then
        (select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'content', content) order by md5(id::text))
         from public.proposals where room_id = v.id and status = 'pending') end,
    'card', case when cur.id is null then null else jsonb_build_object('id', cur.id, 'kind', cur.kind,
        'content', cur.content, 'target', cur.target_player_ids[1]) end,
    'guess', case when g.id is null then null else jsonb_build_object('id', g.id, 'content', g.content,
        'ends_at', g.guess_ends_at, 'answered', exists (select 1 from public.author_guesses
          where round_element_id = g.id and player_id = p.id)) end,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('content', content, 'skipped', skipped)
        order by sequence_number desc), '[]') from public.round_elements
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

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.create_room(text), public.join_room(text, text), public.set_count(uuid, int),
  public.set_ready(uuid, boolean), public.add_card(uuid, text, text), public.launch_round(uuid, jsonb),
  public.finish_card(uuid, uuid, boolean), public.guess_author(uuid, uuid, uuid),
  public.vote_director(uuid, uuid), public.get_state(text) from public, anon;
grant execute on function public.create_room(text), public.join_room(text, text), public.set_count(uuid, int),
  public.set_ready(uuid, boolean), public.add_card(uuid, text, text), public.launch_round(uuid, jsonb),
  public.finish_card(uuid, uuid, boolean), public.guess_author(uuid, uuid, uuid),
  public.vote_director(uuid, uuid), public.get_state(text) to authenticated;
