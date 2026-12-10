-- Live rooms: public accessibility + room lifecycle.
--
-- Two problems with the first version of live rooms:
--
-- 1. "Live now" was only reachable by signed-in members. `listLiveRooms()`
--    required `getCurrentUser()` and joined the `live_rooms` and `users` tables
--    from the browser under RLS, so a visitor who was not signed in — or any
--    member whose `users` read was blocked — saw an empty list and could never
--    join a broadcast, even though the room itself was public.
--
-- 2. A room only closed on an explicit `live_end`. Closing the tab, losing the
--    network, or a crashed browser left `status = 'live'` forever: the room
--    stayed in the listing and every viewer who joined it waited on a WebRTC
--    offer that was never going to arrive.
--
-- This migration adds, without touching the existing `app_rpc_ext` branches:
--
--   * `app_live_rooms()`   — a SECURITY DEFINER read that returns the public
--                            listing (room card + host card + viewer count) to
--                            anon and authenticated callers.
--   * `live_rooms.heartbeat_at` + `app_live_rpc('live_heartbeat')` — the host
--                            pings while it is on air; rooms that stop pinging
--                            are retired.
--   * `app_live_rpc('live_leave')` — a viewer can leave, so `viewer_count` is
--                            not inflated by every historical participant.
--   * a BEFORE INSERT trigger on `live_rooms` — starting a new room closes the
--                            host's previous one, so one host never leaves two
--                            "live" rooms behind.

alter table public.live_rooms
  add column if not exists heartbeat_at timestamp not null default now();

create index if not exists live_rooms_live_heartbeat_idx
  on public.live_rooms (status, heartbeat_at desc);

-- ---------------------------------------------------------------------------
-- A room is on air for 90 seconds after its last heartbeat. The client pings
-- every 15 s, so this tolerates several missed pings, a throttled background
-- tab, or a short reconnect — but not a host that has gone away.
-- ---------------------------------------------------------------------------
create or replace function public.app_expire_live_rooms()
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  with stale as (
    update public.live_rooms
       set status = 'ended',
           ended_at = coalesce(ended_at, heartbeat_at + interval '90 seconds')::timestamp
     where status = 'live'
       and heartbeat_at < now() - interval '90 seconds'
    returning id
  )
  select count(*) into v_count from stale;
  return coalesce(v_count, 0);
end $$;

-- ---------------------------------------------------------------------------
-- One host, one live room: starting a new broadcast retires any room an earlier
-- session left open (closed tab, crashed browser, lost network).
-- ---------------------------------------------------------------------------
create or replace function public.app_live_room_single()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.status = 'live' then
    update public.live_rooms
       set status = 'ended', ended_at = now()::timestamp
     where host_id = new.host_id and status = 'live' and id <> new.id;
  end if;
  return new;
end $$;

drop trigger if exists live_rooms_single_live on public.live_rooms;
create trigger live_rooms_single_live
  before insert on public.live_rooms
  for each row execute function public.app_live_room_single();

-- ---------------------------------------------------------------------------
-- Public listing. Safe for anon: it exposes only what is already public (the
-- room card, the host's public profile columns, and how many people are in the
-- room). Participant identities are never returned.
-- ---------------------------------------------------------------------------
create or replace function public.app_live_rooms()
returns table (
  id integer,
  host_id integer,
  title text,
  description text,
  mode text,
  status text,
  created_at timestamp,
  ended_at timestamp,
  host_name text,
  host_username text,
  host_avatar text,
  viewer_count integer
)
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  -- Retire rooms that stopped heartbeating before listing anything.
  perform public.app_expire_live_rooms();

  return query
  select r.id,
         r.host_id,
         r.title,
         r.description,
         r.mode,
         r.status,
         r.created_at,
         r.ended_at,
         u.name,
         u.username,
         u.avatar_url,
         (select count(*)::int from public.live_room_participants p where p.room_id = r.id)
    from public.live_rooms r
    join public.users u on u.id = r.host_id
   where r.status = 'live'
     and r.heartbeat_at >= now() - interval '90 seconds'
   order by r.created_at desc
   limit 50;
end $$;

-- ---------------------------------------------------------------------------
-- Liveness actions that the browser calls directly (`supabase.rpc('app_live_rpc')`).
-- Every branch re-derives the caller from their JWT, so a client cannot ping or
-- end somebody else's room.
-- ---------------------------------------------------------------------------
create or replace function public.app_live_rpc(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_require_actor();
  v_id integer := (p_payload->>'roomId')::int;
  v_room public.live_rooms%rowtype;
begin
  if v_id is null then raise exception 'room_not_found'; end if;

  select * into v_room from public.live_rooms where id = v_id;
  if not found then raise exception 'room_not_found'; end if;

  if p_action = 'live_heartbeat' then
    if v_room.host_id <> v_actor then raise exception 'forbidden' using errcode = '42501'; end if;
    if v_room.status <> 'live' then raise exception 'room_not_found'; end if;
    update public.live_rooms set heartbeat_at = now()::timestamp where id = v_id;
    return jsonb_build_object('success', true, 'roomId', v_id);
  end if;

  if p_action = 'live_leave' then
    delete from public.live_room_participants where room_id = v_id and user_id = v_actor;
    return jsonb_build_object('success', true);
  end if;

  if p_action = 'live_end' then
    if v_room.host_id <> v_actor then raise exception 'forbidden' using errcode = '42501'; end if;
    update public.live_rooms
       set status = 'ended', ended_at = now()::timestamp
     where id = v_id;
    delete from public.live_room_participants where room_id = v_id;
    return jsonb_build_object('success', true);
  end if;

  raise exception 'unknown_action:%', p_action;
end $$;

-- `revoke ... from public` is not enough on Supabase: new functions inherit
-- execute for anon/authenticated explicitly, so revoke those roles too.
revoke execute on function public.app_expire_live_rooms() from public, anon, authenticated;
revoke execute on function public.app_live_room_single() from public, anon, authenticated;
revoke execute on function public.app_live_rooms() from public, anon, authenticated;
revoke execute on function public.app_live_rpc(text, jsonb) from public, anon, authenticated;
grant execute on function public.app_live_rooms() to anon, authenticated;
grant execute on function public.app_live_rpc(text, jsonb) to authenticated;
