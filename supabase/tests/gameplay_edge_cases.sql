-- Manual regression suite for the gameplay edge cases.
-- Run in the Supabase SQL Editor. The outer transaction is rolled back:
-- no test users, rooms, players, cards, or votes are retained.

begin;

do $$
declare
  u uuid := gen_random_uuid();
  recovery_user uuid := gen_random_uuid();
  room_code text;
  room uuid;
  host_player uuid;
  director uuid;
  innocent uuid;
  proposal uuid;
  active_card uuid;
  second_card uuid;
  guess_card uuid;
  token text := '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  state jsonb;
  debug_state jsonb;
  rejected boolean := false;
  recovered_room_code text;
begin
  insert into auth.users (id, aud, role, is_anonymous, created_at, updated_at)
  values
    (u, 'authenticated', 'authenticated', true, now(), now()),
    (recovery_user, 'authenticated', 'authenticated', true, now(), now());
  perform set_config('request.jwt.claim.sub', u::text, true);

  -- Set up a four-player test room and start a round.
  room_code := public.create_room('EdgeHost');
  select r.id into room from public.rooms r where r.code = room_code;
  select p.id into host_player from public.players p where p.room_id = room and p.user_id = u;
  perform public.test_enable(room);
  perform public.test_add_player(room);
  perform public.test_add_player(room);
  perform public.test_add_player(room);
  perform public.test_action(room, 'bots');
  perform public.set_ready(room, true);

  state := public.get_state(room_code);
  if state->'round'->>'status' <> 'active' then
    raise exception 'FAIL: round did not start';
  end if;
  debug_state := public.get_debug_state(code);
  select (p->>'id')::uuid into director
  from jsonb_array_elements(debug_state->'players') p
  where p->>'pseudo' = debug_state->'rounds'->0->>'director';
  if director is null then raise exception 'FAIL: Director could not be resolved'; end if;
  select p.id into innocent from public.players p
  where p.room_id = room and p.id <> director limit 1;

  -- Joker: a targeted player may use it once, never twice in the same round.
  perform public.test_play_as(room, host_player);
  perform public.add_card(room, 'solo', 'Edge test: first joker', array[innocent]);
  perform public.test_play_as(room, director);
  select p.id into proposal from public.proposals p
  where p.room_id = room and p.content = 'Edge test: first joker';
  perform public.send_card(room, proposal, 0);
  select e.id into active_card from public.round_elements e
  join public.rounds r on r.id = e.round_id
  where r.room_id = room and e.is_active;
  perform public.test_play_as(room, innocent);
  perform public.finish_card(room, active_card, true);
  if not (select p.joker_used from public.players p where p.id = innocent) then
    raise exception 'FAIL: first joker was not consumed';
  end if;

  perform public.test_play_as(room, host_player);
  perform public.add_card(room, 'solo', 'Edge test: second joker', array[innocent]);
  perform public.test_play_as(room, director);
  select p.id into proposal from public.proposals p
  where p.room_id = room and p.content = 'Edge test: second joker';
  perform public.send_card(room, proposal, 0);
  select e.id into second_card from public.round_elements e
  join public.rounds r on r.id = e.round_id
  where r.room_id = room and e.is_active;
  perform public.test_play_as(room, innocent);
  begin
    perform public.finish_card(room, second_card, true);
  exception when others then
    if sqlerrm = 'Joker indisponible' then rejected := true;
    else raise;
    end if;
  end;
  if not rejected then raise exception 'FAIL: second joker use was not rejected'; end if;
  raise notice 'PASS: one joker per player and round';

  -- Author guessing: one answer per player for a card with an author.
  perform public.test_play_as(room, host_player);
  perform public.add_card(room, 'question', 'Edge test: author guessing', array[]::uuid[]);
  perform public.test_play_as(room, director);
  select p.id into proposal from public.proposals p
  where p.room_id = room and p.content = 'Edge test: author guessing';
  perform public.send_card(room, proposal, 0);
  select e.id into guess_card from public.round_elements e
  join public.rounds r on r.id = e.round_id
  where r.room_id = room and e.is_active;
  perform public.test_action(room, 'finish');
  perform public.test_play_as(room, innocent);
  perform public.guess_author(room, guess_card, host_player);
  perform public.guess_author(room, guess_card, director);
  if (select count(*) from public.author_guesses
      where round_element_id = guess_card and player_id = innocent) <> 1 then
    raise exception 'FAIL: duplicate author guess was inserted';
  end if;
  raise notice 'PASS: author guess recorded once; duplicate ignored';

  -- Recovery: a fresh authenticated session can reclaim the same player.
  perform public.test_play_as(room, host_player);
  perform public.set_player_recovery_token(room_code, token);
  perform set_config('request.jwt.claim.sub', recovery_user::text, true);
  recovered_code := public.recover_player(room_code, 'EdgeHost', token);
  if recovered_code <> room_code or not exists (
    select 1 from public.players p where p.id = host_player and p.user_id = recovery_user
  ) then
    raise exception 'FAIL: recovery did not rebind the player to the new session';
  end if;
  raise notice 'PASS: recovery code rebinds player to a new auth session';
end
$$;

rollback;
