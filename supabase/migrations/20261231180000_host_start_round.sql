create or replace function private.start_round(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.rooms; dir uuid; rid uuid;
begin
  perform 1 from public.rooms where id = p_room for update;
  select * into v from public.rooms where id = p_room;
  if v.id is null then raise exception 'Partie introuvable'; end if;
  if v.status = 'finished' then raise exception 'La soirée est terminée'; end if;
  if exists (select 1 from public.rounds
      where room_id = p_room and status in ('setup','active','voting')) then
    raise exception 'Une manche est déjà en cours';
  end if;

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

revoke execute on function private.start_round(uuid) from public, anon, authenticated;

create or replace function public.set_ready(p_room uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  perform 1 from public.rooms where id = p_room for update;
  p := private.me(p_room);
  perform private.tick(p_room);
  if exists (select 1 from public.rounds
      where room_id = p_room and status in ('setup','active','voting')) then return; end if;
  update public.players set is_ready = p_ready where id = p.id;
  if exists (select 1 from public.players where room_id = p_room and not is_ready) then return; end if;
  perform private.start_round(p_room);
end $$;

create or replace function public.start_next_round(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.rooms;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  perform 1 from public.rooms where id = p_room for update;
  select * into v from public.rooms where id = p_room;
  if v.id is null then raise exception 'Partie introuvable'; end if;
  if v.host_user_id <> auth.uid() then raise exception 'Réservé à l’hôte'; end if;
  if v.status = 'finished' then return; end if;

  perform private.tick(p_room);
  if exists (select 1 from public.rounds
      where room_id = p_room and status in ('setup','active','voting')) then
    raise exception 'Une manche est déjà en cours';
  end if;
  if not exists (select 1 from public.rounds where room_id = p_room and status = 'revealed') then
    raise exception 'La manche suivante ne peut pas encore être lancée';
  end if;
  perform private.start_round(p_room);
end $$;

revoke execute on function public.start_next_round(uuid) from public, anon;
grant execute on function public.start_next_round(uuid) to authenticated;
