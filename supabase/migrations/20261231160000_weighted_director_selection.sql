create or replace function private.pick_director(p_room uuid) returns uuid
language sql security definer set search_path = '' as $$
  with recent_roles as (
    select rr.director_player_id
    from private.round_roles rr
    join public.rounds ro on ro.id = rr.round_id
    where ro.room_id = p_room
    order by ro.round_number desc
    limit 5
  ),
  candidates as (
    select pl.id, count(rr.director_player_id)::int as recent_count
    from public.players pl
    left join recent_roles rr on rr.director_player_id = pl.id
    where pl.room_id = p_room
    group by pl.id
  )
  select id
  from candidates
  order by -ln(greatest(random(), 0.000000000001)) * (1.0 + 1.5 * recent_count)
  limit 1;
$$;

revoke execute on function private.pick_director(uuid) from public, anon, authenticated;

create or replace function public.set_ready(p_room uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players; v public.rooms; dir uuid; rid uuid;
begin
  perform 1 from public.rooms where id = p_room for update;
  p := private.me(p_room);
  perform private.tick(p_room);
  select * into v from public.rooms where id = p_room;
  if exists (select 1 from public.rounds
      where room_id = p_room and status in ('setup','active','voting')) then return; end if;
  update public.players set is_ready = p_ready where id = p.id;
  if exists (select 1 from public.players where room_id = p_room and not is_ready) then return; end if;

  dir := private.pick_director(p_room);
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
