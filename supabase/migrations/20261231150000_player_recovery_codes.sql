-- Recovery codes let a player reconnect after losing the anonymous Supabase session.
-- Only a SHA-256 digest is stored; the raw 256-bit code stays with the player.
alter table public.players
  add column if not exists recovery_token_hash text;

create unique index if not exists players_recovery_token_hash_uidx
  on public.players (recovery_token_hash)
  where recovery_token_hash is not null;

create or replace function public.set_player_recovery_token(p_code text, p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_room_id uuid;
  v_player public.players;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Code de récupération invalide';
  end if;

  select id into v_room_id from public.rooms where code = upper(trim(p_code));
  if v_room_id is null then raise exception 'Partie introuvable'; end if;
  v_player := private.me(v_room_id);
  update public.players
    set recovery_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    where id = v_player.id;
end
$function$;

create or replace function public.recover_player(p_code text, p_nickname text, p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_room public.rooms;
  v_player public.players;
  v_hash text;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$'
     or p_nickname is null or length(trim(p_nickname)) = 0 then
    raise exception 'Informations de récupération invalides';
  end if;

  select * into v_room
    from public.rooms
    where code = upper(trim(p_code))
    for update;
  if v_room.id is null then raise exception 'Code ou pseudo ou récupération incorrect'; end if;

  select * into v_player
    from public.players
    where room_id = v_room.id
      and lower(nickname) = lower(trim(p_nickname))
    for update;
  if v_player.id is null then raise exception 'Code ou pseudo ou récupération incorrect'; end if;

  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  if v_player.recovery_token_hash is null or v_player.recovery_token_hash <> v_hash then
    raise exception 'Code ou pseudo ou récupération incorrect';
  end if;

  if exists (
    select 1 from public.players
    where room_id = v_room.id and user_id = auth.uid() and id <> v_player.id
  ) then
    raise exception 'Cette session est déjà liée à un autre joueur de cette partie';
  end if;

  update public.players set user_id = auth.uid() where id = v_player.id;
  return v_room.code;
end
$function$;

revoke all on function public.set_player_recovery_token(text, text) from public, anon;
revoke all on function public.recover_player(text, text, text) from public, anon;
grant execute on function public.set_player_recovery_token(text, text) to authenticated;
grant execute on function public.recover_player(text, text, text) to authenticated;
