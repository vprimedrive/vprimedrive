-- Family & Friends: book rides for up to 3 saved people (children, parents,
-- friends). The booker pays and tracks the ride; the rider gets a 4-digit
-- code that the driver must enter to start the trip. Drivers never see it.

create table public.trusted_contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 80),
  phone text check (phone is null or phone ~ '^\+?[0-9 ]{7,20}$'),
  relationship text not null default 'friend' check (relationship in ('child', 'parent', 'spouse', 'sibling', 'relative', 'friend', 'colleague', 'other')),
  is_child boolean not null default false,
  notes text check (notes is null or char_length(notes) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index trusted_contacts_owner_idx on public.trusted_contacts (owner_id);
create trigger trusted_contacts_updated_at before update on public.trusted_contacts for each row execute function public.set_updated_at();

alter table public.ride_requests
  add column rider_contact_id uuid references public.trusted_contacts (id) on delete set null,
  add column rider_name text,
  add column rider_phone text,
  add column rider_relationship text,
  add column rider_is_child boolean not null default false,
  add column booked_for_other boolean not null default false;

alter table public.trips
  add column rider_contact_id uuid references public.trusted_contacts (id) on delete set null,
  add column rider_name text,
  add column rider_phone text,
  add column rider_relationship text,
  add column rider_is_child boolean not null default false,
  add column booked_for_other boolean not null default false,
  add column rider_code_verified_at timestamptz;

-- The pickup code lives apart from rides so drivers (who can read their trips) never see it.
create table public.rider_codes (
  ride_request_id uuid primary key references public.ride_requests (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now()
);

alter table public.trusted_contacts enable row level security;
alter table public.rider_codes enable row level security;
create policy trusted_contacts_own on public.trusted_contacts for select using (owner_id = auth.uid() or public.is_admin());
create policy rider_codes_booker on public.rider_codes for select using (public.owns_ride_request(ride_request_id));
revoke all on public.trusted_contacts, public.rider_codes from anon;
revoke insert, update, delete, truncate on public.trusted_contacts, public.rider_codes from authenticated;
grant select on public.trusted_contacts, public.rider_codes to authenticated;
grant all on public.trusted_contacts, public.rider_codes to service_role;

-- ---------------------------------------------------------------------------
-- Managing people (max 3)
-- ---------------------------------------------------------------------------
create or replace function public.save_trusted_contact(p_id uuid, p_full_name text, p_phone text, p_relationship text, p_is_child boolean default false, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  c public.trusted_contacts;
begin
  if p_id is null then
    perform 1 from public.profiles where id = uid for update; -- serialise the limit check
    if (select count(*) from public.trusted_contacts where owner_id = uid) >= 3 then
      raise exception 'You can save up to 3 family & friends. Remove one to add someone new.' using hint = 'contact_limit';
    end if;
    insert into public.trusted_contacts (owner_id, full_name, phone, relationship, is_child, notes)
    values (uid, trim(p_full_name), nullif(trim(p_phone), ''), coalesce(p_relationship, 'friend'), coalesce(p_is_child, false) or p_relationship = 'child', nullif(trim(p_notes), ''))
    returning * into c;
  else
    update public.trusted_contacts set full_name = trim(p_full_name), phone = nullif(trim(p_phone), ''),
      relationship = coalesce(p_relationship, relationship), is_child = coalesce(p_is_child, false) or p_relationship = 'child', notes = nullif(trim(p_notes), '')
    where id = p_id and owner_id = uid returning * into c;
    if c.id is null then raise exception 'Contact not found'; end if;
  end if;
  return to_jsonb(c);
end $$;

create or replace function public.delete_trusted_contact(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if exists (select 1 from public.ride_requests where rider_contact_id = p_id and passenger_id = uid and status = 'searching')
     or exists (select 1 from public.trips where rider_contact_id = p_id and passenger_id = uid and status in ('accepted', 'arrived', 'in_progress')) then
    raise exception 'This person has a ride in progress. You can remove them after it ends.';
  end if;
  delete from public.trusted_contacts where id = p_id and owner_id = uid;
end $$;

-- ---------------------------------------------------------------------------
-- Booking for someone
-- ---------------------------------------------------------------------------
-- Stamp the chosen rider onto the request (set for this transaction by request_ride_for_contact).
create or replace function public.stamp_ride_rider()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cid uuid := nullif(current_setting('waka.rider_contact', true), '')::uuid;
  c public.trusted_contacts;
begin
  if cid is null then return new; end if;
  select * into c from public.trusted_contacts where id = cid and owner_id = new.passenger_id;
  if c.id is null then raise exception 'Family & friends contact not found'; end if;
  new.rider_contact_id := c.id; new.rider_name := c.full_name; new.rider_phone := c.phone;
  new.rider_relationship := c.relationship; new.rider_is_child := c.is_child; new.booked_for_other := true;
  return new;
end $$;
create trigger ride_requests_stamp_rider before insert on public.ride_requests for each row execute function public.stamp_ride_rider();

create or replace function public.issue_rider_code()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.booked_for_other then
    insert into public.rider_codes (ride_request_id, code) values (new.id, lpad((floor(random() * 10000))::int::text, 4, '0'));
  end if;
  return new;
end $$;
create trigger ride_requests_issue_code after insert on public.ride_requests for each row execute function public.issue_rider_code();

-- Trips inherit the rider from their request.
create or replace function public.copy_ride_rider()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.ride_requests;
begin
  select * into r from public.ride_requests where id = new.ride_request_id;
  if r.booked_for_other then
    new.rider_contact_id := r.rider_contact_id; new.rider_name := r.rider_name; new.rider_phone := r.rider_phone;
    new.rider_relationship := r.rider_relationship; new.rider_is_child := r.rider_is_child; new.booked_for_other := true;
  end if;
  return new;
end $$;
create trigger trips_copy_rider before insert on public.trips for each row execute function public.copy_ride_rider();

create or replace function public.request_ride_for_contact(
  p_rider_contact_id uuid,
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_est_duration_s integer default null, p_est_distance_m integer default null,
  p_route_polyline text default null, p_preferred_driver_id uuid default null,
  p_vehicle_category public.vehicle_category default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  c public.trusted_contacts;
  r jsonb;
begin
  select * into c from public.trusted_contacts where id = p_rider_contact_id and owner_id = uid;
  if c.id is null then raise exception 'Family & friends contact not found'; end if;
  if exists (select 1 from public.ride_requests where rider_contact_id = c.id and status = 'searching')
     or exists (select 1 from public.trips where rider_contact_id = c.id and status in ('accepted', 'arrived', 'in_progress')) then
    raise exception '% already has a ride in progress', c.full_name;
  end if;
  perform set_config('waka.rider_contact', c.id::text, true);
  r := public.request_ride(p_pickup_lat, p_pickup_lng, p_pickup_address, p_dropoff_lat, p_dropoff_lng, p_dropoff_address,
                           p_est_duration_s, p_est_distance_m, p_route_polyline, p_preferred_driver_id, p_vehicle_category);
  perform set_config('waka.rider_contact', '', true);
  return r || jsonb_build_object('rider_name', c.full_name,
    'rider_code', (select code from public.rider_codes where ride_request_id = (r ->> 'ride_request_id')::uuid));
end $$;

-- Starting a ride booked for someone needs their code.
drop function if exists public.driver_start_trip(uuid);
create or replace function public.driver_start_trip(p_trip_id uuid, p_rider_code text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.trips := public.lock_trip_for_driver(p_trip_id);
  s public.fare_snapshots;
  waited bigint;
  wfee bigint;
begin
  if t.status not in ('accepted', 'arrived') then raise exception 'Trip is % — cannot start', t.status; end if;
  -- Rides booked for family/friends need the rider's 4-digit code (child safety).
  if t.booked_for_other then
    if p_rider_code is null or not exists (select 1 from public.rider_codes c where c.ride_request_id = t.ride_request_id and c.code = trim(p_rider_code)) then
      perform public.log_trip_event(t.id, 'rider_code_rejected');
      raise exception 'Ask % for their 4-digit WAKA code and enter it to start the trip', coalesce(t.rider_name, 'the rider')
        using errcode = 'P0001', hint = 'rider_code_required';
    end if;
    update public.trips set rider_code_verified_at = now() where id = t.id;
  end if;
  select * into s from public.fare_snapshots where trip_id = t.id;
  waited := round(extract(epoch from (now() - coalesce(t.arrived_at, now()))) * 1000)::bigint;
  wfee := public.waiting_fee_kobo(waited, s.free_waiting_seconds, s.waiting_rate_per_minute_kobo);
  update public.trips set
    status = 'in_progress', arrived_at = coalesce(arrived_at, now()), started_at = now(),
    waiting_ms = waited, waiting_fee_kobo = wfee, meter_state = 'idle', meter_updated_at = now(),
    current_fare_kobo = s.base_fare_kobo + s.booking_fee_kobo + wfee
  where id = t.id;
  perform public.log_trip_event(t.id, 'started', jsonb_build_object('waiting_ms', waited, 'rate_per_minute_kobo', s.rate_per_minute_kobo));
  return public.get_trip_view(t.id);
end $$;

-- Drivers see who they're actually picking up.
drop function if exists public.get_my_offers();
create or replace function public.get_my_offers()
returns table (
  offer_id uuid, ride_request_id uuid, expires_at timestamptz, pickup_distance_m integer,
  pickup_address text, pickup_lat double precision, pickup_lng double precision,
  dropoff_address text, dropoff_lat double precision, dropoff_lng double precision,
  est_duration_s integer, est_distance_m integer, est_fare_kobo bigint,
  passenger_name text, passenger_rating numeric, rate_per_minute_kobo bigint,
  rider_name text, rider_relationship text, rider_is_child boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  perform public.expire_stale_offers();
  return query
  select o.id, r.id, o.expires_at, o.pickup_distance_m, r.pickup_address, r.pickup_lat, r.pickup_lng,
         r.dropoff_address, r.dropoff_lat, r.dropoff_lng, r.est_duration_s, r.est_distance_m, r.est_fare_kobo,
         split_part(p.full_name, ' ', 1), pp.rating_avg, f.rate_per_minute_kobo,
         split_part(r.rider_name, ' ', 1), r.rider_relationship, coalesce(r.rider_is_child, false)
  from public.ride_offers o
  join public.ride_requests r on r.id = o.ride_request_id and r.status = 'searching'
  join public.profiles p on p.id = r.passenger_id
  left join public.passenger_profiles pp on pp.user_id = r.passenger_id
  join public.fare_configurations f on f.id = r.fare_configuration_id
  where o.driver_id = uid and o.status = 'pending' and o.expires_at > now()
  order by o.offered_at;
end $$;

-- Developer simulation passes the code automatically when acting as the demo driver.
create or replace function public.dev_driver_act(p_driver_id uuid, p_action text, p_target uuid, p_points jsonb default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_simulation();
  claims text := current_setting('request.jwt.claims', true);
  claim_sub text := current_setting('request.jwt.claim.sub', true);
  result jsonb;
begin
  if p_action not in ('accept', 'decline', 'arrive', 'start', 'ingest', 'end') then
    raise exception 'Unknown action %', p_action;
  end if;
  if not exists (select 1 from public.profiles where id = p_driver_id and is_demo) then
    raise exception 'Only demo drivers can be simulated';
  end if;
  -- Ensure the caller is a participant of what they are simulating.
  if p_action in ('arrive', 'start', 'ingest', 'end') and not exists (
      select 1 from public.trips where id = p_target and driver_id = p_driver_id and passenger_id = uid) and not public.is_admin(uid) then
    raise exception 'You can only simulate the driver of your own trip';
  end if;
  if p_action in ('accept', 'decline') and not exists (
      select 1 from public.ride_offers o join public.ride_requests r on r.id = o.ride_request_id
      where o.id = p_target and o.driver_id = p_driver_id and r.passenger_id = uid) and not public.is_admin(uid) then
    raise exception 'You can only simulate offers for your own ride requests';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_driver_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_driver_id::text, true);
  result := case p_action
    when 'accept' then public.respond_to_offer(p_target, true)
    when 'decline' then public.respond_to_offer(p_target, false)
    when 'arrive' then public.driver_mark_arrived(p_target)
    when 'start' then public.driver_start_trip(p_target, (select c.code from public.rider_codes c join public.trips t on t.ride_request_id = c.ride_request_id where t.id = p_target))
    when 'ingest' then public.ingest_trip_locations(p_target, p_points, 'simulator')
    when 'end' then public.driver_end_trip(p_target)
  end;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);
  return result;
end $$;

-- Admin read model gains the rider columns.
drop view if exists public.v_trips;
create view public.v_trips with (security_invoker = on) as
select t.*,
  pp.full_name as passenger_name, pp.phone as passenger_phone, pp.email as passenger_email,
  dp.full_name as driver_name, dp.phone as driver_phone,
  v.make as vehicle_make, v.model as vehicle_model, v.color as vehicle_color, v.plate_number,
  s.rate_per_minute_kobo, s.commission_bps,
  dl.lat as driver_lat, dl.lng as driver_lng, dl.heading as driver_heading, dl.updated_at as driver_location_at
from public.trips t
left join public.profiles pp on pp.id = t.passenger_id
left join public.profiles dp on dp.id = t.driver_id
left join public.vehicles v on v.id = t.vehicle_id
left join public.fare_snapshots s on s.trip_id = t.id
left join public.driver_locations dl on dl.driver_id = t.driver_id;
grant select on public.v_trips to authenticated;
revoke all on public.v_trips from anon;


-- ---------------------------------------------------------------------------
-- One active ride per rider (you, or each family member)
-- ---------------------------------------------------------------------------
drop index if exists public.ride_requests_one_searching_per_passenger;
create unique index ride_requests_one_searching_per_rider on public.ride_requests
  (passenger_id, coalesce(rider_contact_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'searching';
drop index if exists public.trips_one_active_per_passenger;
create unique index trips_one_active_per_rider on public.trips
  (passenger_id, coalesce(rider_contact_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status in ('accepted', 'arrived', 'in_progress');

create or replace function public.request_ride(
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_est_duration_s integer default null, p_est_distance_m integer default null,
  p_route_polyline text default null, p_preferred_driver_id uuid default null,
  p_vehicle_category public.vehicle_category default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  est jsonb;
  area uuid;
  rid uuid;
  st public.ride_request_status;
begin
  perform public.check_rate_limit('request_ride', 10, 600);
  -- One active ride per RIDER (you, or each family member); unpaid trips block all new bookings.
  if exists (select 1 from public.trips where passenger_id = uid and status = 'awaiting_payment') then
    raise exception 'You already have a trip in progress or awaiting payment. Please pay for it first.';
  end if;
  if exists (select 1 from public.trips where passenger_id = uid and status in ('accepted', 'arrived', 'in_progress')
             and rider_contact_id is not distinct from nullif(current_setting('waka.rider_contact', true), '')::uuid) then
    raise exception 'You already have a trip in progress or awaiting payment';
  end if;
  if exists (select 1 from public.ride_requests where passenger_id = uid and status = 'searching'
             and rider_contact_id is not distinct from nullif(current_setting('waka.rider_contact', true), '')::uuid) then
    raise exception 'You already have an active ride request';
  end if;
  if public.haversine_m(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng) < 50 then
    raise exception 'Pickup and destination are too close together';
  end if;
  if p_preferred_driver_id = uid then raise exception 'You cannot request a ride from yourself'; end if;

  area := public.resolve_service_area(p_pickup_lat, p_pickup_lng);
  est := public.estimate_ride(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng, p_est_duration_s, p_est_distance_m);

  insert into public.ride_requests (
    passenger_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
    est_distance_m, est_duration_s, est_fare_kobo, route_polyline, vehicle_category, preferred_driver_id,
    service_area_id, fare_configuration_id)
  values (
    uid, p_pickup_lat, p_pickup_lng, left(p_pickup_address, 300), p_dropoff_lat, p_dropoff_lng, left(p_dropoff_address, 300),
    (est ->> 'est_distance_m')::int, (est ->> 'est_duration_s')::int, (est ->> 'est_fare_kobo')::bigint,
    p_route_polyline, p_vehicle_category, p_preferred_driver_id, area, (est ->> 'fare_configuration_id')::uuid)
  returning id into rid;

  st := public.dispatch_offers(rid);
  return jsonb_build_object('ride_request_id', rid, 'status', st, 'estimate', est);
end $$;

-- The app opens your own active trip; family rides are tracked from Home.
create or replace function public.get_my_context()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then return null; end if;
  select jsonb_build_object(
    'profile', to_jsonb(p) - 'push_token',
    'roles', coalesce((select jsonb_agg(r.role) from public.user_roles r where r.user_id = uid), '[]'),
    'is_admin', public.is_admin(uid),
    'driver', (select to_jsonb(d) from public.driver_profiles d where d.user_id = uid),
    'vehicle', (select to_jsonb(v) from public.vehicles v where v.driver_id = uid and v.is_active),
    'active_trip_id', (select t.id from public.trips t where (t.driver_id = uid or (t.passenger_id = uid and not t.booked_for_other))
                         and t.status in ('accepted', 'arrived', 'in_progress', 'awaiting_payment')
                         order by t.created_at desc limit 1),
    'active_request_id', (select r.id from public.ride_requests r where r.passenger_id = uid and r.status = 'searching' and not r.booked_for_other limit 1),
    'family_contacts', (select count(*) from public.trusted_contacts c where c.owner_id = uid),
    'simulation_enabled', public.simulation_enabled(),
    'payments_mode', coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated'),
    'unread_notifications', (select count(*) from public.notifications n where n.user_id = uid and n.read_at is null)
  ) into result
  from public.profiles p where p.id = uid;
  return result;
end $$;

revoke execute on function public.save_trusted_contact(uuid, text, text, text, boolean, text), public.delete_trusted_contact(uuid),
  public.request_ride_for_contact(uuid, double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid, public.vehicle_category),
  public.driver_start_trip(uuid, text), public.get_my_offers(), public.stamp_ride_rider(), public.issue_rider_code(), public.copy_ride_rider() from public, anon;
grant execute on function public.save_trusted_contact(uuid, text, text, text, boolean, text), public.delete_trusted_contact(uuid),
  public.request_ride_for_contact(uuid, double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid, public.vehicle_category),
  public.driver_start_trip(uuid, text), public.get_my_offers() to authenticated;
revoke execute on function public.stamp_ride_rider(), public.issue_rider_code(), public.copy_ride_rider() from authenticated;
