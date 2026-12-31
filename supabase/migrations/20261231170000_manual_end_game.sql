create or replace function private.prevent_round_after_finish() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.rooms where id = new.room_id and status = 'finished') then
    raise exception 'La soirée est terminée';
  end if;
  return new;
end;
$$;

create trigger rounds_prevent_after_finish
before insert on public.rounds
for each row execute function private.prevent_round_after_finish();

revoke execute on function private.prevent_round_after_finish() from public, anon, authenticated;

create or replace function public.end_room(p_room uuid) returns void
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
    raise exception 'Termine la manche en cours avant de finir la soirée';
  end if;

  update public.rooms set status = 'finished' where id = p_room;
  update public.players set is_ready = false where room_id = p_room;
end $$;

create or replace function public.get_state(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb; v public.rooms;
begin
  s := private.get_state(p_code);
  select * into v from public.rooms where code = upper(p_code);
  return s || jsonb_build_object('test', v.is_test, 'is_host', v.host_user_id = auth.uid());
end $$;

revoke execute on function public.end_room(uuid), public.get_state(text) from public, anon;
grant execute on function public.end_room(uuid), public.get_state(text) to authenticated;
