-- Book a previous driver again (direct request, no distance limit) + in-app messages
-- between passengers and the drivers they've ridden with.

alter table public.ride_requests add column direct_booking boolean not null default false;

create or replace function public.stamp_direct_booking()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if current_setting('waka.direct_booking', true) = 'on' then
    if new.preferred_driver_id is null then raise exception 'Choose a driver for a direct booking'; end if;
    new.direct_booking := true;
    new.search_expires_at := now() + interval '3 minutes';
  end if;
  return new;
end $$;
create trigger ride_requests_stamp_direct before insert on public.ride_requests for each row execute function public.stamp_direct_booking();

create or replace function public.dispatch_offers(p_request_id uuid)
returns public.ride_request_status language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  r public.ride_requests;
  cfg public.fare_configurations;
  cand record;
  n integer := 0;
  pickup geography;
begin
  select * into r from public.ride_requests where id = p_request_id for update;
  if r.status <> 'searching' then return r.status; end if;
  select * into cfg from public.fare_configurations where id = r.fare_configuration_id;

  if exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.status = 'pending' and o.expires_at > now()) then
    return r.status;
  end if;

  if now() > r.search_expires_at then
    update public.ride_requests set status = 'no_drivers' where id = r.id;
    perform public.notify_user(r.passenger_id, 'no_drivers', 'No drivers available',
      'We could not find a driver nearby. Please try again in a few minutes.', jsonb_build_object('ride_request_id', r.id));
    return 'no_drivers';
  end if;

  pickup := st_setsrid(st_makepoint(r.pickup_lng, r.pickup_lat), 4326)::geography;

  -- Direct booking: only the chosen (previous) driver, wherever they are.
  if r.direct_booking then
    if exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.status in ('declined', 'expired', 'cancelled')) then
      update public.ride_requests set status = 'no_drivers' where id = r.id;
      perform public.notify_user(r.passenger_id, 'direct_unavailable',
        coalesce((select split_part(full_name, ' ', 1) from public.profiles where id = r.preferred_driver_id), 'Your driver') || ' can''t take this ride',
        'Send them a message, or book the nearest available driver instead.', jsonb_build_object('ride_request_id', r.id, 'driver_id', r.preferred_driver_id));
      return 'no_drivers';
    end if;
    select d.user_id, case when l.driver_id is null then null else round(st_distance(l.location, pickup))::int end as dist into cand
    from public.driver_profiles d
    join public.profiles p on p.id = d.user_id and p.account_status = 'active'
    join public.vehicles v on v.driver_id = d.user_id and v.is_active
    left join public.driver_locations l on l.driver_id = d.user_id
    where d.user_id = r.preferred_driver_id and d.status = 'approved' and d.is_online
      and not exists (select 1 from public.trips t where t.driver_id = d.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
      and not exists (select 1 from public.ride_offers o where o.driver_id = d.user_id and o.status = 'pending' and o.expires_at > now())
    limit 1;
    if not found then
      update public.ride_requests set status = 'no_drivers' where id = r.id;
      perform public.notify_user(r.passenger_id, 'direct_unavailable', 'Your driver is not available',
        'They went offline or are busy. Send them a message, or book the nearest driver instead.', jsonb_build_object('ride_request_id', r.id, 'driver_id', r.preferred_driver_id));
      return 'no_drivers';
    end if;
    insert into public.ride_offers (ride_request_id, driver_id, pickup_distance_m, expires_at)
    values (r.id, cand.user_id, cand.dist, now() + make_interval(secs => greatest(cfg.offer_timeout_seconds, 120)));
    perform public.notify_user(cand.user_id, 'ride_request', 'Direct ride request',
      coalesce((select split_part(full_name, ' ', 1) from public.profiles where id = r.passenger_id), 'A passenger') || ' (rode with you before) wants you: '
        || r.pickup_address || coalesce(' (' || round(cand.dist / 1000.0, 1) || ' km away)', ''),
      jsonb_build_object('ride_request_id', r.id, 'direct', true));
    update public.ride_requests set attempts = attempts + 1 where id = r.id;
    return 'searching';
  end if;

  for cand in
    select d.user_id, round(st_distance(l.location, pickup))::int as dist
    from public.driver_profiles d
    join public.profiles p on p.id = d.user_id and p.account_status = 'active'
    join public.driver_locations l on l.driver_id = d.user_id and l.updated_at > now() - interval '5 minutes'
    join public.vehicles v on v.driver_id = d.user_id and v.is_active
    where d.status = 'approved' and d.is_online
      and d.user_id <> r.passenger_id
      and (r.vehicle_category is null or v.category = r.vehicle_category)
      and (r.preferred_driver_id is null or d.user_id = r.preferred_driver_id
           or exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = r.preferred_driver_id))
      and not exists (select 1 from public.trips t where t.driver_id = d.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
      and not exists (select 1 from public.ride_offers o where o.driver_id = d.user_id and o.status = 'pending' and o.expires_at > now())
      and not exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = d.user_id)
      and st_dwithin(l.location, pickup, cfg.search_radius_km * 1000)
    order by (d.user_id = r.preferred_driver_id) desc nulls last, dist asc, d.online_since asc nulls last
    limit case when r.preferred_driver_id is not null
                and not exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = r.preferred_driver_id)
               then 1 else cfg.offer_batch_size end
  loop
    insert into public.ride_offers (ride_request_id, driver_id, pickup_distance_m, expires_at)
    values (r.id, cand.user_id, cand.dist, now() + make_interval(secs => cfg.offer_timeout_seconds));
    perform public.notify_user(cand.user_id, 'ride_request', 'New ride request',
      'Pickup: ' || r.pickup_address || ' (' || round(cand.dist / 1000.0, 1) || ' km away)',
      jsonb_build_object('ride_request_id', r.id));
    n := n + 1;
  end loop;

  if n = 0 then
    update public.ride_requests set status = 'no_drivers' where id = r.id;
    perform public.notify_user(r.passenger_id, 'no_drivers', 'No drivers available',
      'All nearby drivers are busy right now. Please try again shortly.', jsonb_build_object('ride_request_id', r.id));
    return 'no_drivers';
  end if;
  update public.ride_requests set attempts = attempts + n where id = r.id;
  return 'searching';
end $$;

drop function if exists public.get_my_offers();
create or replace function public.get_my_offers()
returns table (
  offer_id uuid, ride_request_id uuid, expires_at timestamptz, pickup_distance_m integer,
  pickup_address text, pickup_lat double precision, pickup_lng double precision,
  dropoff_address text, dropoff_lat double precision, dropoff_lng double precision,
  est_duration_s integer, est_distance_m integer, est_fare_kobo bigint,
  passenger_name text, passenger_rating numeric, rate_per_minute_kobo bigint,
  rider_name text, rider_relationship text, rider_is_child boolean, is_direct boolean, rides_together integer)
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  perform public.expire_stale_offers();
  return query
  select o.id, r.id, o.expires_at, o.pickup_distance_m, r.pickup_address, r.pickup_lat, r.pickup_lng,
         r.dropoff_address, r.dropoff_lat, r.dropoff_lng, r.est_duration_s, r.est_distance_m, r.est_fare_kobo,
         split_part(p.full_name, ' ', 1), pp.rating_avg, f.rate_per_minute_kobo,
         split_part(r.rider_name, ' ', 1), r.rider_relationship, coalesce(r.rider_is_child, false), r.direct_booking,
         (select count(*)::int from public.trips tt where tt.driver_id = uid and tt.passenger_id = r.passenger_id and tt.status = 'completed')
  from public.ride_offers o
  join public.ride_requests r on r.id = o.ride_request_id and r.status = 'searching'
  join public.profiles p on p.id = r.passenger_id
  left join public.passenger_profiles pp on pp.user_id = r.passenger_id
  join public.fare_configurations f on f.id = r.fare_configuration_id
  where o.driver_id = uid and o.status = 'pending' and o.expires_at > now()
  order by o.offered_at;
end $$;

-- Has this passenger completed a trip with this driver?
create or replace function public.rode_together(p_passenger uuid, p_driver uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.trips where passenger_id = p_passenger and driver_id = p_driver and status = 'completed');
$$;

create or replace function public.request_ride_direct(
  p_driver_id uuid,
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_est_duration_s integer default null, p_est_distance_m integer default null,
  p_route_polyline text default null, p_rider_contact_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  d record;
  r jsonb;
begin
  if not public.rode_together(uid, p_driver_id) then
    raise exception 'You can only book drivers you have ridden with before' using hint = 'not_past_driver';
  end if;
  select split_part(p.full_name, ' ', 1) as name, dp.is_online, dp.status, p.account_status,
         exists (select 1 from public.trips t where t.driver_id = p_driver_id and t.status in ('accepted', 'arrived', 'in_progress')) as busy
    into d
  from public.driver_profiles dp join public.profiles p on p.id = dp.user_id where dp.user_id = p_driver_id;
  if d.status is distinct from 'approved' or d.account_status <> 'active' then
    raise exception 'This driver is not taking rides on WAKA at the moment' using hint = 'driver_unavailable';
  end if;
  if not d.is_online then
    raise exception '% is offline right now. Send them a message to ask when they are available.', d.name using hint = 'driver_offline';
  end if;
  if d.busy then
    raise exception '% is on another trip right now. Try again in a little while or send them a message.', d.name using hint = 'driver_busy';
  end if;
  perform set_config('waka.direct_booking', 'on', true);
  if p_rider_contact_id is null then
    r := public.request_ride(p_pickup_lat, p_pickup_lng, p_pickup_address, p_dropoff_lat, p_dropoff_lng, p_dropoff_address,
                             p_est_duration_s, p_est_distance_m, p_route_polyline, p_driver_id, null);
  else
    r := public.request_ride_for_contact(p_rider_contact_id, p_pickup_lat, p_pickup_lng, p_pickup_address, p_dropoff_lat, p_dropoff_lng, p_dropoff_address,
                             p_est_duration_s, p_est_distance_m, p_route_polyline, p_driver_id, null);
  end if;
  perform set_config('waka.direct_booking', '', true);
  return r || jsonb_build_object('driver_name', d.name, 'direct', true);
end $$;

-- Drivers I've ridden with, with live availability.
create or replace function public.get_my_past_drivers(p_lat double precision default null, p_lng double precision default null)
returns table (
  driver_id uuid, full_name text, avatar_url text, rating numeric, trips_together integer, last_trip_at timestamptz,
  vehicle_make text, vehicle_model text, vehicle_color text, plate_number text, vehicle_category public.vehicle_category,
  availability text, distance_m integer, conversation_id uuid, unread integer)
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  return query
  with mine as (
    select t.driver_id, count(*)::int as n, max(t.completed_at) as last_at
    from public.trips t where t.passenger_id = uid and t.status = 'completed' and t.driver_id is not null
    group by t.driver_id)
  select m.driver_id, p.full_name, p.avatar_url, dp.rating_avg, m.n, m.last_at,
         v.make, v.model, v.color, v.plate_number, v.category,
         case when dp.status <> 'approved' or p.account_status <> 'active' then 'unavailable'
              when not dp.is_online then 'offline'
              when exists (select 1 from public.trips t where t.driver_id = m.driver_id and t.status in ('accepted', 'arrived', 'in_progress')) then 'busy'
              else 'online' end,
         case when p_lat is null or l.driver_id is null or not dp.is_online then null
              else round(st_distance(l.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography))::int end,
         c.id,
         (select count(*)::int from public.messages msg where msg.conversation_id = c.id and msg.sender_id <> uid and msg.read_at is null)
  from mine m
  join public.profiles p on p.id = m.driver_id
  join public.driver_profiles dp on dp.user_id = m.driver_id
  left join public.vehicles v on v.driver_id = m.driver_id and v.is_active
  left join public.driver_locations l on l.driver_id = m.driver_id
  left join public.conversations c on c.passenger_id = uid and c.driver_id = m.driver_id
  order by (case when dp.is_online then 0 else 1 end), m.last_at desc nulls last;
end $$;

-- ------------------------------------------------------------------ Messages
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  unique (passenger_id, driver_id),
  check (passenger_id <> driver_id)
);
create index conversations_driver_idx on public.conversations (driver_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'availability_check', 'available', 'not_available')),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);

create or replace function public.is_conversation_member(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.conversations c where c.id = p_conversation_id and auth.uid() in (c.passenger_id, c.driver_id));
$$;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
create policy conversations_member on public.conversations for select using (auth.uid() in (passenger_id, driver_id) or public.is_admin());
create policy messages_member on public.messages for select using (public.is_conversation_member(conversation_id) or public.is_admin());
revoke all on public.conversations, public.messages from anon;
revoke insert, update, delete, truncate on public.conversations, public.messages from authenticated;
grant select on public.conversations, public.messages to authenticated;
grant all on public.conversations, public.messages to service_role;

-- Open (or create) a chat with someone I've had a completed trip with. Works from either side.
create or replace function public.start_conversation(p_other_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  pid uuid; did uuid; cid uuid;
begin
  if public.rode_together(uid, p_other_id) then pid := uid; did := p_other_id;
  elsif public.rode_together(p_other_id, uid) then pid := p_other_id; did := uid;
  else raise exception 'You can only message people you have completed a WAKA trip with';
  end if;
  insert into public.conversations (passenger_id, driver_id) values (pid, did)
  on conflict (passenger_id, driver_id) do update set passenger_id = excluded.passenger_id
  returning id into cid;
  return cid;
end $$;

create or replace function public.send_chat_message(p_conversation_id uuid, p_body text, p_kind text default 'text')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  c public.conversations;
  m public.messages;
  other uuid;
  me text;
begin
  select * into c from public.conversations where id = p_conversation_id;
  if c.id is null or uid not in (c.passenger_id, c.driver_id) then raise exception 'Conversation not found'; end if;
  if p_kind not in ('text', 'availability_check', 'available', 'not_available') then raise exception 'Unknown message type'; end if;
  if p_kind = 'availability_check' and uid <> c.passenger_id then raise exception 'Only passengers can ask about availability'; end if;
  if p_kind in ('available', 'not_available') and uid <> c.driver_id then raise exception 'Only drivers can answer availability'; end if;
  perform public.check_rate_limit('send_chat_message', 30, 60);
  insert into public.messages (conversation_id, sender_id, kind, body) values (c.id, uid, p_kind, left(trim(p_body), 1000)) returning * into m;
  update public.conversations set last_message_at = m.created_at where id = c.id;
  other := case when uid = c.passenger_id then c.driver_id else c.passenger_id end;
  select split_part(full_name, ' ', 1) into me from public.profiles where id = uid;
  perform public.notify_user(other, 'message',
    case p_kind when 'availability_check' then coalesce(me, 'A passenger') || ' asks if you''re available'
                when 'available' then coalesce(me, 'Your driver') || ' is available ✅'
                when 'not_available' then coalesce(me, 'Your driver') || ' isn''t available right now'
                else coalesce(me, 'New message') end,
    left(m.body, 140), jsonb_build_object('conversation_id', c.id));
  return to_jsonb(m);
end $$;

create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if not public.is_conversation_member(p_conversation_id) then raise exception 'Conversation not found'; end if;
  update public.messages set read_at = now() where conversation_id = p_conversation_id and sender_id <> uid and read_at is null;
  update public.notifications set read_at = now() where user_id = uid and type = 'message' and read_at is null and data ->> 'conversation_id' = p_conversation_id::text;
end $$;

create or replace function public.get_my_conversations()
returns table (
  conversation_id uuid, other_id uuid, other_name text, other_avatar_url text, my_role text,
  other_availability text, last_message text, last_kind text, last_sender_is_me boolean, last_message_at timestamptz, unread integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  return query
  select c.id, o.id, o.full_name, o.avatar_url,
         case when c.passenger_id = uid then 'passenger' else 'driver' end,
         case when c.passenger_id <> uid then null
              when dp.status <> 'approved' then 'unavailable'
              when not dp.is_online then 'offline'
              when exists (select 1 from public.trips t where t.driver_id = c.driver_id and t.status in ('accepted', 'arrived', 'in_progress')) then 'busy'
              else 'online' end,
         lm.body, lm.kind, lm.sender_id = uid, coalesce(lm.created_at, c.created_at),
         (select count(*)::int from public.messages x where x.conversation_id = c.id and x.sender_id <> uid and x.read_at is null)
  from public.conversations c
  join public.profiles o on o.id = case when c.passenger_id = uid then c.driver_id else c.passenger_id end
  left join public.driver_profiles dp on dp.user_id = c.driver_id
  left join lateral (select * from public.messages m where m.conversation_id = c.id order by m.created_at desc limit 1) lm on true
  where uid in (c.passenger_id, c.driver_id)
  order by coalesce(lm.created_at, c.created_at) desc;
end $$;

create or replace function public.get_conversation(p_conversation_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  c public.conversations;
  o public.profiles;
begin
  select * into c from public.conversations where id = p_conversation_id;
  if c.id is null or uid not in (c.passenger_id, c.driver_id) then raise exception 'Conversation not found'; end if;
  select * into o from public.profiles where id = case when c.passenger_id = uid then c.driver_id else c.passenger_id end;
  return jsonb_build_object(
    'id', c.id, 'my_role', case when c.passenger_id = uid then 'passenger' else 'driver' end,
    'other', jsonb_build_object('id', o.id, 'full_name', o.full_name, 'avatar_url', o.avatar_url),
    'driver_id', c.driver_id,
    'availability', (select case when dp.status <> 'approved' then 'unavailable' when not dp.is_online then 'offline'
        when exists (select 1 from public.trips t where t.driver_id = c.driver_id and t.status in ('accepted', 'arrived', 'in_progress')) then 'busy'
        else 'online' end from public.driver_profiles dp where dp.user_id = c.driver_id),
    'vehicle', (select jsonb_build_object('make', v.make, 'model', v.model, 'color', v.color, 'plate_number', v.plate_number)
                from public.vehicles v where v.driver_id = c.driver_id and v.is_active limit 1),
    'trips_together', (select count(*) from public.trips t where t.passenger_id = c.passenger_id and t.driver_id = c.driver_id and t.status = 'completed'));
end $$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.conversations;
  end if;
end $$;

-- get_my_context: unread chat count
create or replace function public.unread_messages_count()
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
  where auth.uid() in (c.passenger_id, c.driver_id) and m.sender_id <> auth.uid() and m.read_at is null;
$$;

revoke execute on function public.stamp_direct_booking(), public.rode_together(uuid, uuid) from public, anon, authenticated;
revoke execute on function
  public.request_ride_direct(uuid, double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid),
  public.get_my_past_drivers(double precision, double precision), public.start_conversation(uuid), public.send_chat_message(uuid, text, text),
  public.mark_conversation_read(uuid), public.get_my_conversations(), public.get_conversation(uuid), public.unread_messages_count(),
  public.is_conversation_member(uuid), public.get_my_offers() from public, anon;
grant execute on function
  public.request_ride_direct(uuid, double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid),
  public.get_my_past_drivers(double precision, double precision), public.start_conversation(uuid), public.send_chat_message(uuid, text, text),
  public.mark_conversation_read(uuid), public.get_my_conversations(), public.get_conversation(uuid), public.unread_messages_count(),
  public.is_conversation_member(uuid), public.get_my_offers() to authenticated;
