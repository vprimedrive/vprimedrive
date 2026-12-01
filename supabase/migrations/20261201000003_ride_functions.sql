-- VPrime Drive — user, driver, ride, trip and payment RPCs.
-- Every state change goes through these SECURITY DEFINER functions; clients
-- have read-only access to the underlying tables via RLS.

-- ---------------------------------------------------------------------------
-- Session context and modes
-- ---------------------------------------------------------------------------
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
    'active_trip_id', (select t.id from public.trips t where (t.passenger_id = uid or t.driver_id = uid)
                         and t.status in ('accepted', 'arrived', 'in_progress', 'awaiting_payment')
                         order by t.created_at desc limit 1),
    'active_request_id', (select r.id from public.ride_requests r where r.passenger_id = uid and r.status = 'searching' limit 1),
    'simulation_enabled', public.simulation_enabled(),
    'payments_mode', coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated'),
    'unread_notifications', (select count(*) from public.notifications n where n.user_id = uid and n.read_at is null)
  ) into result
  from public.profiles p where p.id = uid;
  return result;
end $$;

create or replace function public.update_my_profile(p_full_name text default null, p_phone text default null, p_avatar_url text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  update public.profiles set
    full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
    phone = case when p_phone is null then phone else nullif(trim(p_phone), '') end,
    phone_verified = case when p_phone is not null and p_phone is distinct from phone then false else phone_verified end,
    avatar_url = coalesce(p_avatar_url, avatar_url)
  where id = uid;
end $$;

create or replace function public.register_push_token(p_token text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.profiles set push_token = nullif(p_token, '') where id = auth.uid();
$$;

create or replace function public.complete_onboarding(p_full_name text, p_phone text, p_intended_mode text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if p_intended_mode not in ('passenger', 'driver', 'both') then
    raise exception 'Choose passenger, driver or both';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Please enter your full name';
  end if;
  update public.profiles
     set full_name = trim(p_full_name), phone = nullif(trim(p_phone), ''), intended_mode = p_intended_mode,
         onboarding_completed = true
   where id = uid;
  if p_intended_mode in ('driver', 'both') then
    insert into public.driver_profiles (user_id) values (uid) on conflict do nothing;
  end if;
  return public.get_my_context();
end $$;

-- Switch between Passenger and Driver mode. Driver mode requires approval.
create or replace function public.set_active_mode(p_mode public.app_role)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  st public.driver_status;
begin
  if p_mode = 'admin' then raise exception 'Invalid mode'; end if;
  if p_mode = 'driver' then
    select status into st from public.driver_profiles where user_id = uid;
    if st is null then
      raise exception 'Register as a driver first' using errcode = 'P0001', hint = 'register_driver';
    elsif st <> 'approved' then
      raise exception 'Driver mode unlocks once your application is approved (status: %)', replace(st::text, '_', ' ')
        using errcode = 'P0001', hint = 'driver_not_approved';
    end if;
  else
    if exists (select 1 from public.trips where driver_id = uid and status in ('accepted', 'arrived', 'in_progress')) then
      raise exception 'Finish your active trip before switching to passenger mode';
    end if;
    update public.driver_profiles set is_online = false, online_since = null where user_id = uid and is_online;
  end if;
  update public.profiles set active_mode = p_mode where id = uid;
  return public.get_my_context();
end $$;

-- ---------------------------------------------------------------------------
-- Driver registration
-- ---------------------------------------------------------------------------
create or replace function public.save_driver_application(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  st public.driver_status;
  vid uuid;
begin
  insert into public.driver_profiles (user_id) values (uid) on conflict do nothing;
  select status into st from public.driver_profiles where user_id = uid for update;
  if st not in ('incomplete', 'rejected') then
    raise exception 'Your application is % and can no longer be edited', replace(st::text, '_', ' ');
  end if;

  update public.driver_profiles set
    residential_address = coalesce(p ->> 'residential_address', residential_address),
    license_number = coalesce(p ->> 'license_number', license_number),
    license_expiry = coalesce((p ->> 'license_expiry')::date, license_expiry),
    government_id_type = coalesce(p ->> 'government_id_type', government_id_type),
    government_id_number = coalesce(p ->> 'government_id_number', government_id_number)
  where user_id = uid;

  if p ? 'full_name' or p ? 'phone' then
    update public.profiles set
      full_name = coalesce(nullif(trim(p ->> 'full_name'), ''), full_name),
      phone = coalesce(nullif(trim(p ->> 'phone'), ''), phone)
    where id = uid;
  end if;

  if p ? 'vehicle' then
    select id into vid from public.vehicles where driver_id = uid and is_active;
    if vid is null then
      insert into public.vehicles (driver_id, make, model, year, color, plate_number, category, photo_path)
      values (uid, p #>> '{vehicle,make}', p #>> '{vehicle,model}', (p #>> '{vehicle,year}')::int,
              p #>> '{vehicle,color}', upper(trim(p #>> '{vehicle,plate_number}')),
              coalesce((p #>> '{vehicle,category}')::public.vehicle_category, 'economy'), p #>> '{vehicle,photo_path}');
    else
      update public.vehicles set
        make = coalesce(p #>> '{vehicle,make}', make),
        model = coalesce(p #>> '{vehicle,model}', model),
        year = coalesce((p #>> '{vehicle,year}')::int, year),
        color = coalesce(p #>> '{vehicle,color}', color),
        plate_number = coalesce(upper(trim(p #>> '{vehicle,plate_number}')), plate_number),
        category = coalesce((p #>> '{vehicle,category}')::public.vehicle_category, category),
        photo_path = coalesce(p #>> '{vehicle,photo_path}', photo_path)
      where id = vid;
    end if;
  end if;
  return public.get_my_context();
exception when unique_violation then
  raise exception 'That registration number is already registered to another vehicle';
end $$;

create or replace function public.add_driver_document(p_type public.document_type, p_storage_path text, p_expires_at date default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  st public.driver_status;
  doc_id uuid;
begin
  select status into st from public.driver_profiles where user_id = uid;
  if st is null then raise exception 'Start your driver application first'; end if;
  if st not in ('incomplete', 'rejected', 'approved') then
    raise exception 'Documents cannot be changed while your application is %', replace(st::text, '_', ' ');
  end if;
  if split_part(p_storage_path, '/', 1) <> uid::text then
    raise exception 'Invalid document path';
  end if;
  -- Replace the previous upload of the same type (keeps history clean for review).
  delete from public.driver_documents where driver_id = uid and document_type = p_type and status <> 'approved' and p_type <> 'other';
  insert into public.driver_documents (driver_id, document_type, storage_path, expires_at)
  values (uid, p_type, p_storage_path, p_expires_at) returning id into doc_id;
  return doc_id;
end $$;

create or replace function public.driver_application_checklist(uid uuid default auth.uid())
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  d public.driver_profiles;
  p public.profiles;
  required text[];
  missing text[] := '{}';
  t text;
begin
  if uid is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  select * into d from public.driver_profiles where user_id = uid;
  select * into p from public.profiles where id = uid;
  select coalesce(array(select jsonb_array_elements_text(public.get_setting('required_documents'))),
                  array['profile_photo', 'government_id', 'drivers_license', 'vehicle_photo', 'insurance'])
    into required;
  if coalesce(p.full_name, '') = '' then missing := array_append(missing, 'full_name'); end if;
  if p.phone is null then missing := array_append(missing, 'phone'); end if;
  if d.residential_address is null then missing := array_append(missing, 'residential_address'); end if;
  if d.license_number is null then missing := array_append(missing, 'license_number'); end if;
  if d.license_expiry is null then missing := array_append(missing, 'license_expiry');
  elsif d.license_expiry < current_date then missing := array_append(missing, 'license_expired'); end if;
  if d.government_id_number is null then missing := array_append(missing, 'government_id_number'); end if;
  if not exists (select 1 from public.vehicles v where v.driver_id = uid and v.is_active) then
    missing := array_append(missing, 'vehicle');
  end if;
  foreach t in array required loop
    if not exists (select 1 from public.driver_documents x where x.driver_id = uid and x.document_type::text = t) then
      missing := array_append(missing, ('document:' || t));
    end if;
  end loop;
  return jsonb_build_object('status', d.status, 'missing', to_jsonb(missing), 'required_documents', to_jsonb(required),
                            'complete', cardinality(missing) = 0);
end $$;

create or replace function public.submit_driver_application()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  chk jsonb;
  st public.driver_status;
begin
  select status into st from public.driver_profiles where user_id = uid for update;
  if st is null then raise exception 'Start your driver application first'; end if;
  if st not in ('incomplete', 'rejected') then
    raise exception 'Application already %', replace(st::text, '_', ' ');
  end if;
  chk := public.driver_application_checklist(uid);
  if not (chk ->> 'complete')::boolean then
    raise exception 'Application incomplete: %', (select string_agg(x, ', ') from jsonb_array_elements_text(chk -> 'missing') x);
  end if;
  update public.driver_profiles set status = 'pending_review', submitted_at = now(), rejection_reason = null where user_id = uid;
  perform public.notify_user(uid, 'driver_application', 'Application received',
    'We are reviewing your documents. You will be notified once approved.');
  perform public.notify_admins('driver_registration', 'New driver application',
    (select full_name from public.profiles where id = uid) || ' submitted a driver application.', jsonb_build_object('driver_id', uid));
  return public.get_my_context();
end $$;

-- ---------------------------------------------------------------------------
-- Driver availability and location
-- ---------------------------------------------------------------------------
create or replace function public.driver_set_online(p_online boolean, p_lat double precision default null, p_lng double precision default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
begin
  if p_online then
    if not public.is_approved_driver(uid) then
      raise exception 'Only approved drivers can go online' using errcode = '42501';
    end if;
    if not exists (select 1 from public.vehicles where driver_id = uid and is_active) then
      raise exception 'Add an active vehicle before going online';
    end if;
    if p_lat is null or p_lng is null then
      raise exception 'Your location is required to go online';
    end if;
    perform public.upsert_driver_location(uid, p_lat, p_lng, null, null, null);
    update public.driver_profiles set is_online = true, online_since = coalesce(online_since, now()) where user_id = uid;
    update public.profiles set active_mode = 'driver' where id = uid;
  else
    update public.driver_profiles set is_online = false, online_since = null where user_id = uid;
    -- Release any requests waiting on this driver so they move on immediately.
    update public.ride_offers set status = 'declined', responded_at = now()
      where driver_id = uid and status = 'pending';
    perform public.dispatch_offers(r.id) from public.ride_requests r
      where r.status = 'searching' and exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = uid);
  end if;
  return jsonb_build_object('is_online', p_online);
end $$;

create or replace function public.upsert_driver_location(
  p_driver uuid, p_lat double precision, p_lng double precision,
  p_heading double precision, p_speed double precision, p_accuracy double precision)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid coordinates';
  end if;
  insert into public.driver_locations (driver_id, location, lat, lng, heading, speed_mps, accuracy_m, updated_at)
  values (p_driver, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_lat, p_lng, p_heading, p_speed, p_accuracy, now())
  on conflict (driver_id) do update set
    location = excluded.location, lat = excluded.lat, lng = excluded.lng, heading = excluded.heading,
    speed_mps = excluded.speed_mps, accuracy_m = excluded.accuracy_m, updated_at = now();
end $$;

create or replace function public.update_driver_location(
  p_lat double precision, p_lng double precision,
  p_heading double precision default null, p_speed double precision default null, p_accuracy double precision default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
begin
  if not public.is_approved_driver(uid) then
    raise exception 'Only approved drivers share location' using errcode = '42501';
  end if;
  perform public.upsert_driver_location(uid, p_lat, p_lng, p_heading, p_speed, p_accuracy);
  -- "Driver approaching" notification, once per trip.
  select * into t from public.trips where driver_id = uid and status = 'accepted' and approaching_notified_at is null;
  if found and public.haversine_m(p_lat, p_lng, t.pickup_lat, t.pickup_lng) < 500 then
    update public.trips set approaching_notified_at = now() where id = t.id;
    perform public.notify_user(t.passenger_id, 'driver_approaching', 'Your driver is almost here',
      'Your driver is less than 500 m from the pickup point.', jsonb_build_object('trip_id', t.id));
    perform public.log_trip_event(t.id, 'driver_approaching');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Discovery and estimates
-- ---------------------------------------------------------------------------
create or replace function public.nearby_drivers(
  p_lat double precision, p_lng double precision, p_radius_km numeric default null, p_category public.vehicle_category default null)
returns table (
  driver_id uuid, full_name text, avatar_url text, rating numeric, rating_count integer,
  vehicle_make text, vehicle_model text, vehicle_color text, plate_number text, vehicle_category public.vehicle_category,
  lat double precision, lng double precision, heading double precision, distance_m integer, eta_seconds integer)
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare
  radius numeric;
begin
  perform public.assert_active_user();
  radius := coalesce(p_radius_km, (public.active_fare_config(public.resolve_service_area(p_lat, p_lng))).search_radius_km, 5);
  return query
  select d.user_id,
         split_part(p.full_name, ' ', 1) || coalesce(' ' || left(nullif(split_part(p.full_name, ' ', 2), ''), 1) || '.', ''),
         p.avatar_url, d.rating_avg, d.rating_count,
         v.make, v.model, v.color, v.plate_number, v.category,
         -- Coarsen idle driver positions (~100 m) to protect driver privacy.
         round(l.lat::numeric, 3)::double precision, round(l.lng::numeric, 3)::double precision, l.heading,
         round(st_distance(l.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography))::int,
         -- road factor 1.3, 25 km/h city average
         round(st_distance(l.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) * 1.3 / 6.94)::int
  from public.driver_profiles d
  join public.profiles p on p.id = d.user_id and p.account_status = 'active'
  join public.driver_locations l on l.driver_id = d.user_id and l.updated_at > now() - interval '5 minutes'
  join public.vehicles v on v.driver_id = d.user_id and v.is_active
  where d.status = 'approved' and d.is_online
    and d.user_id <> auth.uid()
    and (p_category is null or v.category = p_category)
    and not exists (select 1 from public.trips t where t.driver_id = d.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
    and st_dwithin(l.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, radius * 1000)
  order by 14
  limit 20;
end $$;

create or replace function public.estimate_ride(
  p_pickup_lat double precision, p_pickup_lng double precision,
  p_dropoff_lat double precision, p_dropoff_lng double precision,
  p_est_duration_s integer default null, p_est_distance_m integer default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  cfg public.fare_configurations;
  dist integer;
  dur integer;
  b jsonb;
begin
  cfg := public.active_fare_config(public.resolve_service_area(p_pickup_lat, p_pickup_lng));
  if cfg.id is null then raise exception 'Pricing is not configured'; end if;
  dist := coalesce(p_est_distance_m, round(public.haversine_m(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng) * 1.3)::int);
  dur := coalesce(p_est_duration_s, round(dist / 6.94)::int);
  b := public.compute_fare_breakdown(dur::bigint * 1000, 0, public.snapshot_from_config(cfg));
  return jsonb_build_object(
    'est_distance_m', dist, 'est_duration_s', dur, 'est_fare_kobo', b -> 'total_kobo', 'breakdown', b,
    'fare_configuration_id', cfg.id, 'rate_per_minute_kobo', cfg.rate_per_minute_kobo,
    'base_fare_kobo', cfg.base_fare_kobo, 'booking_fee_kobo', cfg.booking_fee_kobo,
    'minimum_fare_kobo', cfg.minimum_fare_kobo, 'search_radius_km', cfg.search_radius_km);
end $$;

-- ---------------------------------------------------------------------------
-- Matching
-- ---------------------------------------------------------------------------
-- Offer the request to the next most suitable driver(s). Internal.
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

-- Expire overdue offers and re-dispatch. Called lazily by clients and by pg_cron.
create or replace function public.expire_stale_offers()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  rid uuid;
  n integer := 0;
begin
  for rid in
    with expired as (
      update public.ride_offers set status = 'expired', responded_at = now()
      where status = 'pending' and expires_at <= now()
      returning ride_request_id
    )
    select distinct ride_request_id from expired
    union
    select id from public.ride_requests where status = 'searching' and search_expires_at < now()
  loop
    perform public.dispatch_offers(rid);
    n := n + 1;
  end loop;
  return n;
end $$;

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
  if exists (select 1 from public.trips where passenger_id = uid and status in ('accepted', 'arrived', 'in_progress', 'awaiting_payment')) then
    raise exception 'You already have a trip in progress or awaiting payment';
  end if;
  if exists (select 1 from public.ride_requests where passenger_id = uid and status = 'searching') then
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

create or replace function public.get_ride_request_status(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  r public.ride_requests;
begin
  select * into r from public.ride_requests where id = p_request_id;
  if r.id is null or (r.passenger_id <> uid and not public.is_admin(uid)) then
    raise exception 'Ride request not found' using errcode = 'P0002';
  end if;
  if r.status = 'searching' then
    update public.ride_offers set status = 'expired', responded_at = now()
     where ride_request_id = r.id and status = 'pending' and expires_at <= now();
    perform public.dispatch_offers(r.id);
    select * into r from public.ride_requests where id = p_request_id;
  end if;
  return jsonb_build_object(
    'id', r.id, 'status', r.status, 'attempts', r.attempts,
    'trip_id', (select t.id from public.trips t where t.ride_request_id = r.id),
    'pending_offers', (select count(*) from public.ride_offers o where o.ride_request_id = r.id and o.status = 'pending'),
    'search_expires_at', r.search_expires_at);
end $$;

create or replace function public.cancel_ride_request(p_request_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  r public.ride_requests;
begin
  select * into r from public.ride_requests where id = p_request_id for update;
  if r.id is null or r.passenger_id <> uid then raise exception 'Ride request not found'; end if;
  if r.status <> 'searching' and r.status <> 'no_drivers' then
    raise exception 'This request can no longer be cancelled here';
  end if;
  update public.ride_requests set status = 'cancelled', cancel_reason = coalesce(p_reason, 'Cancelled by passenger') where id = r.id;
  update public.ride_offers set status = 'cancelled', responded_at = now() where ride_request_id = r.id and status = 'pending';
end $$;

-- Offers visible to the calling driver (also triggers lazy expiry).
create or replace function public.get_my_offers()
returns table (
  offer_id uuid, ride_request_id uuid, expires_at timestamptz, pickup_distance_m integer,
  pickup_address text, pickup_lat double precision, pickup_lng double precision,
  dropoff_address text, dropoff_lat double precision, dropoff_lng double precision,
  est_duration_s integer, est_distance_m integer, est_fare_kobo bigint,
  passenger_name text, passenger_rating numeric, rate_per_minute_kobo bigint)
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  perform public.expire_stale_offers();
  return query
  select o.id, r.id, o.expires_at, o.pickup_distance_m, r.pickup_address, r.pickup_lat, r.pickup_lng,
         r.dropoff_address, r.dropoff_lat, r.dropoff_lng, r.est_duration_s, r.est_distance_m, r.est_fare_kobo,
         split_part(p.full_name, ' ', 1), pp.rating_avg, f.rate_per_minute_kobo
  from public.ride_offers o
  join public.ride_requests r on r.id = o.ride_request_id and r.status = 'searching'
  join public.profiles p on p.id = r.passenger_id
  left join public.passenger_profiles pp on pp.user_id = r.passenger_id
  join public.fare_configurations f on f.id = r.fare_configuration_id
  where o.driver_id = uid and o.status = 'pending' and o.expires_at > now()
  order by o.offered_at;
end $$;

-- Accept or decline. Acceptance is atomic: the request row is locked and
-- only a request still in 'searching' can be assigned.
create or replace function public.respond_to_offer(p_offer_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  o public.ride_offers;
  r public.ride_requests;
  cfg public.fare_configurations;
  vid uuid;
  tid uuid;
  snap public.fare_snapshots;
begin
  select * into o from public.ride_offers where id = p_offer_id;
  if o.id is null or o.driver_id <> uid then raise exception 'Ride request not found' using errcode = 'P0002'; end if;
  -- Lock the request first, then re-read the offer under the lock.
  select * into r from public.ride_requests where id = o.ride_request_id for update;
  select * into o from public.ride_offers where id = p_offer_id for update;

  if o.status <> 'pending' then
    raise exception 'This ride request is no longer available' using errcode = 'P0001', hint = 'offer_unavailable';
  end if;
  if o.expires_at <= now() then
    update public.ride_offers set status = 'expired', responded_at = now() where id = o.id;
    perform public.dispatch_offers(r.id);
    raise exception 'This ride request has expired' using errcode = 'P0001', hint = 'offer_expired';
  end if;

  if not p_accept then
    update public.ride_offers set status = 'declined', responded_at = now() where id = o.id;
    perform public.dispatch_offers(r.id);
    return jsonb_build_object('accepted', false);
  end if;

  if not public.is_approved_driver(uid) then
    raise exception 'Only approved drivers can accept rides' using errcode = '42501';
  end if;
  if not exists (select 1 from public.driver_profiles where user_id = uid and is_online) then
    raise exception 'Go online to accept rides';
  end if;
  if exists (select 1 from public.trips where driver_id = uid and status in ('accepted', 'arrived', 'in_progress')) then
    raise exception 'You already have an active trip';
  end if;
  if r.status <> 'searching' then
    update public.ride_offers set status = 'cancelled', responded_at = now() where id = o.id;
    raise exception 'This ride has already been taken by another driver' using errcode = 'P0001', hint = 'offer_unavailable';
  end if;

  select id into vid from public.vehicles where driver_id = uid and is_active;
  select * into cfg from public.fare_configurations where id = r.fare_configuration_id;

  update public.ride_requests set status = 'accepted' where id = r.id;
  update public.ride_offers set status = 'accepted', responded_at = now() where id = o.id;
  update public.ride_offers set status = 'cancelled', responded_at = now()
   where ride_request_id = r.id and id <> o.id and status = 'pending';

  insert into public.trips (ride_request_id, passenger_id, driver_id, vehicle_id, pickup_lat, pickup_lng, pickup_address,
                            dropoff_lat, dropoff_lng, dropoff_address, route_polyline)
  values (r.id, r.passenger_id, uid, vid, r.pickup_lat, r.pickup_lng, r.pickup_address,
          r.dropoff_lat, r.dropoff_lng, r.dropoff_address, r.route_polyline)
  returning id into tid;

  -- Lock in the pricing that was quoted when the passenger requested.
  snap := public.snapshot_from_config(cfg);
  snap.id := gen_random_uuid();
  snap.trip_id := tid;
  insert into public.fare_snapshots select snap.*;

  perform public.log_trip_event(tid, 'accepted', jsonb_build_object('offer_id', o.id, 'pickup_distance_m', o.pickup_distance_m));
  return jsonb_build_object('accepted', true, 'trip_id', tid);
end $$;

-- ---------------------------------------------------------------------------
-- Trip lifecycle
-- ---------------------------------------------------------------------------
create or replace function public.lock_trip_for_driver(p_trip_id uuid)
returns public.trips language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or t.driver_id <> uid then raise exception 'Trip not found' using errcode = 'P0002'; end if;
  return t;
end $$;

create or replace function public.driver_mark_arrived(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips := public.lock_trip_for_driver(p_trip_id);
begin
  if t.status <> 'accepted' then raise exception 'Trip is % — cannot mark arrival', t.status; end if;
  update public.trips set status = 'arrived', arrived_at = now() where id = t.id;
  perform public.log_trip_event(t.id, 'arrived');
  return public.get_trip_view(t.id);
end $$;

create or replace function public.driver_start_trip(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.trips := public.lock_trip_for_driver(p_trip_id);
  s public.fare_snapshots;
  waited bigint;
  wfee bigint;
begin
  if t.status not in ('accepted', 'arrived') then raise exception 'Trip is % — cannot start', t.status; end if;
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

-- Build an accumulator from the trip's stored running meter.
create or replace function public.trip_meter_acc(t public.trips)
returns public.meter_acc language sql immutable as $$
  select row(t.active_ms, t.stationary_ms, t.stationary_run_ms, t.distance_m::double precision,
             case when t.last_point_at is null then 'idle'::public.meter_state else t.meter_state end,
             t.last_lat, t.last_lng, t.last_point_at, t.accepted_points, t.rejected_points,
             t.speed_mismatches, t.flag_reasons, null, null, null)::public.meter_acc;
$$;

-- Ingest a batch of GPS fixes from the driver's phone. Points are JSON
-- objects {lat, lng, t (epoch ms), speed?, accuracy?, heading?}.
create or replace function public.ingest_trip_locations(p_trip_id uuid, p_points jsonb, p_source text default 'device')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.trips := public.lock_trip_for_driver(p_trip_id);
  s public.fare_snapshots;
  m public.meter_acc;
  pt jsonb;
  ts timestamptz;
  inserted_id bigint;
  dupes integer := 0;
  was_flagged boolean;
  last_valid jsonb;
begin
  if t.status <> 'in_progress' then raise exception 'Trip is not in progress' using hint = 'trip_not_in_progress'; end if;
  if jsonb_typeof(p_points) <> 'array' or jsonb_array_length(p_points) > 300 then
    raise exception 'Send between 1 and 300 points per batch';
  end if;
  if p_source not in ('device', 'simulator') then raise exception 'Invalid source'; end if;
  if p_source = 'simulator' and not public.simulation_enabled() then
    raise exception 'GPS simulation is disabled on this server' using errcode = '42501';
  end if;
  perform public.check_rate_limit('ingest_trip_locations', 120, 60);

  select * into s from public.fare_snapshots where trip_id = t.id;
  m := public.trip_meter_acc(t);
  was_flagged := t.is_flagged;

  for pt in select value from jsonb_array_elements(p_points) order by (value ->> 't')::bigint loop
    ts := to_timestamp(((pt ->> 't')::bigint) / 1000.0);
    if (pt ->> 'lat') is null or (pt ->> 'lng') is null or (pt ->> 't') is null then continue; end if;
    if ts < t.started_at - interval '5 seconds' then
      insert into public.trip_locations (trip_id, recorded_at, lat, lng, speed_mps, accuracy_m, heading, is_valid, rejection_reason, source)
      values (t.id, ts, (pt ->> 'lat')::float8, (pt ->> 'lng')::float8, (pt ->> 'speed')::float8, (pt ->> 'accuracy')::float8,
              (pt ->> 'heading')::float8, false, 'before_trip_start', p_source)
      on conflict (trip_id, recorded_at) do nothing;
      continue;
    end if;
    m := public.meter_step(m, s, (pt ->> 'lat')::float8, (pt ->> 'lng')::float8, ts,
                           (pt ->> 'speed')::float8, (pt ->> 'accuracy')::float8, now());
    insert into public.trip_locations (trip_id, recorded_at, lat, lng, speed_mps, accuracy_m, heading, is_valid, is_moving, rejection_reason, source)
    values (t.id, ts, (pt ->> 'lat')::float8, (pt ->> 'lng')::float8, (pt ->> 'speed')::float8, (pt ->> 'accuracy')::float8,
            (pt ->> 'heading')::float8, m.step_accepted, m.step_moving, m.step_rejection, p_source)
    on conflict (trip_id, recorded_at) do nothing
    returning id into inserted_id;
    if inserted_id is null then
      dupes := dupes + 1; -- duplicate delivery of the same fix: ignored
    elsif m.step_accepted then
      last_valid := pt;
    end if;
    inserted_id := null;
  end loop;

  update public.trips set
    active_ms = m.active_ms, stationary_ms = m.stationary_ms, stationary_run_ms = m.stationary_run_ms,
    distance_m = round(m.distance_m::numeric, 2), meter_state = m.state,
    last_lat = m.last_lat, last_lng = m.last_lng, last_point_at = m.last_t, meter_updated_at = now(),
    accepted_points = m.accepted, rejected_points = m.rejected, speed_mismatches = m.speed_mismatches,
    flag_reasons = m.flags, is_flagged = cardinality(m.flags) > 0 and m.flags <> array['gps_gap'],
    current_fare_kobo = s.base_fare_kobo + s.booking_fee_kobo + coalesce(t.waiting_fee_kobo, 0)
                        + public.metered_fare_kobo(m.active_ms, s.rate_per_minute_kobo)
  where id = t.id
  returning * into t;

  if last_valid is not null then
    perform public.upsert_driver_location(t.driver_id, (last_valid ->> 'lat')::float8, (last_valid ->> 'lng')::float8,
      (last_valid ->> 'heading')::float8, (last_valid ->> 'speed')::float8, (last_valid ->> 'accuracy')::float8);
  end if;

  if t.is_flagged and not was_flagged then
    perform public.log_trip_event(t.id, 'flagged', jsonb_build_object('reasons', t.flag_reasons));
    perform public.notify_admins('suspicious_trip', 'Suspicious trip activity',
      'Trip ' || left(t.id::text, 8) || ' flagged: ' || array_to_string(t.flag_reasons, ', '), jsonb_build_object('trip_id', t.id));
  end if;

  return jsonb_build_object(
    'trip_id', t.id, 'meter_state', t.meter_state, 'active_ms', t.active_ms, 'stationary_ms', t.stationary_ms,
    'stationary_run_ms', t.stationary_run_ms, 'distance_m', t.distance_m, 'current_fare_kobo', t.current_fare_kobo,
    'accepted_points', t.accepted_points, 'rejected_points', t.rejected_points, 'duplicates', dupes,
    'is_flagged', t.is_flagged, 'flag_reasons', t.flag_reasons, 'meter_updated_at', t.meter_updated_at);
end $$;

-- Authoritative full recompute from every stored fix (used at trip end).
create or replace function public.recompute_trip_meter(p_trip_id uuid)
returns public.meter_acc language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.fare_snapshots;
  m public.meter_acc := public.new_meter();
  loc record;
begin
  select * into s from public.fare_snapshots where trip_id = p_trip_id;
  for loc in
    select id, lat, lng, recorded_at, speed_mps, accuracy_m, received_at, rejection_reason
    from public.trip_locations where trip_id = p_trip_id order by recorded_at
  loop
    if loc.rejection_reason = 'before_trip_start' then continue; end if;
    m := public.meter_step(m, s, loc.lat, loc.lng, loc.recorded_at, loc.speed_mps, loc.accuracy_m, loc.received_at);
    update public.trip_locations set is_valid = m.step_accepted, is_moving = m.step_moving, rejection_reason = m.step_rejection
     where id = loc.id and (is_valid is distinct from m.step_accepted or is_moving is distinct from m.step_moving);
  end loop;
  return m;
end $$;

create or replace function public.driver_end_trip(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.trips := public.lock_trip_for_driver(p_trip_id);
  s public.fare_snapshots;
  m public.meter_acc;
  b jsonb;
  mode text := coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated');
begin
  if t.status <> 'in_progress' then raise exception 'Trip is not in progress'; end if;
  select * into s from public.fare_snapshots where trip_id = t.id;
  m := public.recompute_trip_meter(t.id);
  b := public.compute_fare_breakdown(m.active_ms, t.waiting_ms, s);

  update public.trips set
    status = case when (b ->> 'total_kobo')::bigint > 0 then 'awaiting_payment'::public.trip_status else 'completed'::public.trip_status end,
    ended_at = now(),
    completed_at = case when (b ->> 'total_kobo')::bigint > 0 then null else now() end,
    meter_state = 'idle',
    active_ms = m.active_ms, stationary_ms = m.stationary_ms, distance_m = round(m.distance_m::numeric, 2),
    accepted_points = m.accepted, rejected_points = m.rejected, speed_mismatches = m.speed_mismatches,
    flag_reasons = m.flags, is_flagged = cardinality(m.flags) > 0 and m.flags <> array['gps_gap'],
    base_fare_kobo = (b ->> 'base_fare_kobo')::bigint,
    metered_fare_kobo = (b ->> 'metered_fare_kobo')::bigint,
    waiting_fee_kobo = (b ->> 'waiting_fee_kobo')::bigint,
    booking_fee_kobo = (b ->> 'booking_fee_kobo')::bigint,
    minimum_fare_applied = (b ->> 'minimum_fare_applied')::boolean,
    total_fare_kobo = (b ->> 'total_kobo')::bigint,
    current_fare_kobo = (b ->> 'total_kobo')::bigint,
    commission_kobo = (b ->> 'commission_kobo')::bigint,
    driver_earning_kobo = (b ->> 'driver_earning_kobo')::bigint
  where id = t.id;

  if (b ->> 'total_kobo')::bigint > 0 then
    insert into public.payments (trip_id, passenger_id, amount_kobo, provider, reference)
    values (t.id, t.passenger_id, (b ->> 'total_kobo')::bigint,
            case when mode = 'paystack' then 'paystack' else 'simulated' end,
            'VPD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)));
  end if;
  perform public.log_trip_event(t.id, 'ended', b);
  return public.get_trip_view(t.id);
end $$;

create or replace function public.cancel_trip(p_trip_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
  s public.fare_snapshots;
  fee bigint := 0;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or (uid <> t.passenger_id and uid <> t.driver_id) then raise exception 'Trip not found'; end if;
  if t.status not in ('accepted', 'arrived') then
    raise exception 'A trip that has started cannot be cancelled. The driver should end the trip instead.';
  end if;
  select * into s from public.fare_snapshots where trip_id = t.id;
  -- Passenger cancelling after the driver has arrived pays the cancellation fee.
  if uid = t.passenger_id and t.status = 'arrived' and s.cancellation_fee_kobo > 0 then
    fee := s.cancellation_fee_kobo;
  end if;
  update public.trips set status = 'cancelled', cancelled_at = now(), cancelled_by = uid,
    cancel_reason = coalesce(nullif(trim(p_reason), ''), case when uid = t.passenger_id then 'Cancelled by passenger' else 'Cancelled by driver' end),
    cancellation_fee_kobo = fee
  where id = t.id;
  update public.ride_requests set status = 'cancelled', cancel_reason = 'Trip cancelled' where id = t.ride_request_id;
  if fee > 0 then
    insert into public.payments (trip_id, passenger_id, purpose, amount_kobo, provider, reference)
    values (t.id, t.passenger_id, 'cancellation_fee', fee,
            case when coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated') = 'paystack' then 'paystack' else 'simulated' end,
            'VPC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)));
  end if;
  perform public.log_trip_event(t.id, 'cancelled', jsonb_build_object('by', case when uid = t.passenger_id then 'passenger' else 'driver' end, 'fee_kobo', fee));
  return public.get_trip_view(t.id);
end $$;

-- Everything a participant (or admin) needs to render a trip.
create or replace function public.get_trip_view(p_trip_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  t public.trips;
  is_participant boolean;
begin
  select * into t from public.trips where id = p_trip_id;
  if t.id is null then raise exception 'Trip not found' using errcode = 'P0002'; end if;
  is_participant := uid in (t.passenger_id, t.driver_id);
  if not is_participant and not public.is_admin(uid) then raise exception 'Trip not found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'trip', to_jsonb(t),
    'role', case when uid = t.passenger_id then 'passenger' when uid = t.driver_id then 'driver' else 'admin' end,
    'snapshot', (select to_jsonb(s) from public.fare_snapshots s where s.trip_id = t.id),
    'breakdown', case when t.total_fare_kobo is not null then
        public.compute_fare_breakdown(t.active_ms, t.waiting_ms, (select s from public.fare_snapshots s where s.trip_id = t.id)) end,
    'driver', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url,
                 'phone', case when t.status in ('accepted', 'arrived', 'in_progress') or not is_participant then p.phone end,
                 'rating', d.rating_avg, 'rating_count', d.rating_count)
               from public.profiles p join public.driver_profiles d on d.user_id = p.id where p.id = t.driver_id),
    'vehicle', (select jsonb_build_object('make', v.make, 'model', v.model, 'color', v.color, 'plate_number', v.plate_number,
                 'category', v.category, 'year', v.year, 'photo_path', v.photo_path) from public.vehicles v where v.id = t.vehicle_id),
    'passenger', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url,
                 'phone', case when t.status in ('accepted', 'arrived', 'in_progress') or not is_participant then p.phone end,
                 'rating', pp.rating_avg)
               from public.profiles p left join public.passenger_profiles pp on pp.user_id = p.id where p.id = t.passenger_id),
    'driver_location', case when t.status in ('accepted', 'arrived', 'in_progress') or not is_participant then
        (select jsonb_build_object('lat', l.lat, 'lng', l.lng, 'heading', l.heading, 'updated_at', l.updated_at)
           from public.driver_locations l where l.driver_id = t.driver_id) end,
    'payment', (select to_jsonb(x) - 'provider_response' - 'access_code' from public.payments x where x.trip_id = t.id order by x.created_at desc limit 1),
    'my_rating', (select to_jsonb(r) from public.ratings r where r.trip_id = t.id and r.rater_id = uid),
    'server_time', now());
end $$;

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
-- Returns the payment to collect for a trip, creating a fresh attempt when the
-- previous one failed (provider references cannot be reused).
create or replace function public.prepare_trip_payment(p_trip_id uuid, p_payment_method_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
  pay public.payments;
  mode text := coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated');
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or t.passenger_id <> uid then raise exception 'Trip not found'; end if;
  if p_payment_method_id is not null and not exists (select 1 from public.payment_methods where id = p_payment_method_id and user_id = uid) then
    raise exception 'Payment method not found';
  end if;
  select * into pay from public.payments where trip_id = t.id and status in ('pending', 'success') order by created_at desc limit 1;
  if pay.id is not null and pay.status = 'success' then
    return to_jsonb(pay) - 'provider_response';
  end if;
  if pay.id is null then
    if not exists (select 1 from public.payments where trip_id = t.id) then
      raise exception 'Nothing to pay for this trip';
    end if;
    insert into public.payments (trip_id, passenger_id, purpose, amount_kobo, provider, reference, payment_method_id)
    select t.id, t.passenger_id, x.purpose, x.amount_kobo, case when mode = 'paystack' then 'paystack' else 'simulated' end,
           'VPD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)), p_payment_method_id
    from public.payments x where x.trip_id = t.id order by x.created_at desc limit 1
    returning * into pay;
  elsif p_payment_method_id is not null then
    update public.payments set payment_method_id = p_payment_method_id where id = pay.id returning * into pay;
  end if;
  return to_jsonb(pay) - 'provider_response';
end $$;

-- Idempotent settlement. Only callable by trusted server code (webhooks,
-- verification) and the guarded simulator below — never by clients.
create or replace function public.finalize_payment(
  p_reference text, p_success boolean, p_amount_kobo bigint default null,
  p_provider_payload jsonb default null, p_failure_reason text default null, p_channel text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pay public.payments;
  t public.trips;
  s public.fare_snapshots;
  commission bigint;
  net bigint;
begin
  select * into pay from public.payments where reference = p_reference for update;
  if pay.id is null then raise exception 'Unknown payment reference'; end if;
  if pay.status in ('success', 'refunded') then
    return jsonb_build_object('status', pay.status, 'already_processed', true, 'payment_id', pay.id);
  end if;

  if not p_success then
    update public.payments set status = 'failed', failure_reason = coalesce(p_failure_reason, 'Payment declined'),
      provider_response = p_provider_payload, channel = coalesce(p_channel, channel) where id = pay.id;
    perform public.notify_user(pay.passenger_id, 'payment_failed', 'Payment unsuccessful',
      'Your payment of ₦' || to_char(pay.amount_kobo / 100.0, 'FM999,999,990.00') || ' did not go through. Please try again.',
      jsonb_build_object('trip_id', pay.trip_id));
    perform public.notify_admins('payment_failed', 'Failed payment', 'Payment ' || pay.reference || ' failed: ' || coalesce(p_failure_reason, 'declined'),
      jsonb_build_object('payment_id', pay.id, 'trip_id', pay.trip_id));
    return jsonb_build_object('status', 'failed', 'payment_id', pay.id);
  end if;

  if p_amount_kobo is not null and p_amount_kobo <> pay.amount_kobo then
    update public.payments set status = 'failed', failure_reason = 'Amount mismatch: received ' || p_amount_kobo || ' kobo',
      provider_response = p_provider_payload where id = pay.id;
    perform public.notify_admins('payment_failed', 'Payment amount mismatch',
      'Payment ' || pay.reference || ' reported ' || p_amount_kobo || ' kobo, expected ' || pay.amount_kobo, jsonb_build_object('payment_id', pay.id));
    return jsonb_build_object('status', 'failed', 'reason', 'amount_mismatch', 'payment_id', pay.id);
  end if;

  update public.payments set status = 'success', paid_at = now(), provider_response = p_provider_payload,
    channel = coalesce(p_channel, channel), failure_reason = null where id = pay.id;
  -- Any other pending attempts for the same purpose are now void.
  update public.payments set status = 'abandoned' where trip_id = pay.trip_id and purpose = pay.purpose and status = 'pending' and id <> pay.id;

  select * into t from public.trips where id = pay.trip_id for update;
  select * into s from public.fare_snapshots where trip_id = t.id;

  if pay.purpose = 'trip_fare' then
    commission := t.commission_kobo;
    net := t.driver_earning_kobo;
    update public.trips set status = 'completed', completed_at = now() where id = t.id;
  else
    commission := public.div_round_half_up(pay.amount_kobo * s.commission_bps, 10000);
    net := pay.amount_kobo - commission;
  end if;

  insert into public.driver_earnings (driver_id, trip_id, payment_id, gross_kobo, commission_kobo, net_kobo)
  values (t.driver_id, t.id, pay.id, pay.amount_kobo, commission, net);
  insert into public.platform_commissions (trip_id, payment_id, amount_kobo, commission_bps)
  values (t.id, pay.id, commission, s.commission_bps);
  insert into public.transactions (user_id, trip_id, payment_id, type, direction, amount_kobo, description) values
    (t.passenger_id, t.id, pay.id, case when pay.purpose = 'trip_fare' then 'trip_payment' else 'cancellation_fee' end::public.transaction_type,
       'debit', pay.amount_kobo, case when pay.purpose = 'trip_fare' then 'Trip to ' || t.dropoff_address else 'Cancellation fee' end),
    (t.driver_id, t.id, pay.id, 'driver_earning', 'credit', net, 'Earnings for trip ' || left(t.id::text, 8)),
    (null, t.id, pay.id, 'commission', 'credit', commission, 'Platform commission (' || (s.commission_bps / 100.0)::text || '%)');

  perform public.notify_user(t.passenger_id, 'payment_success', 'Payment successful',
    'Paid ₦' || to_char(pay.amount_kobo / 100.0, 'FM999,999,990.00') || '. Thanks for riding with VPrime Drive!', jsonb_build_object('trip_id', t.id));
  perform public.notify_user(t.driver_id, 'earnings_update', 'Earnings updated',
    'You earned ₦' || to_char(net / 100.0, 'FM999,999,990.00') || ' for this trip.', jsonb_build_object('trip_id', t.id));
  perform public.log_trip_event(t.id, 'payment_success', jsonb_build_object('payment_id', pay.id, 'amount_kobo', pay.amount_kobo));
  return jsonb_build_object('status', 'success', 'payment_id', pay.id, 'trip_id', t.id);
end $$;

-- Demo-only: settle a simulated payment. Refused unless the server is in
-- simulated payments mode, so it can never fake a Paystack payment.
create or replace function public.simulate_payment(p_payment_id uuid, p_succeed boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  pay public.payments;
begin
  select * into pay from public.payments where id = p_payment_id;
  if pay.id is null or pay.passenger_id <> uid then raise exception 'Payment not found'; end if;
  if coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated') <> 'simulated' or pay.provider <> 'simulated' then
    raise exception 'Simulated payments are disabled. Use Paystack checkout.' using errcode = '42501';
  end if;
  if pay.status <> 'pending' then raise exception 'This payment is already %', pay.status; end if;
  return public.finalize_payment(pay.reference, p_succeed, pay.amount_kobo,
    jsonb_build_object('simulated', true, 'at', now()), case when p_succeed then null else 'Simulated decline' end, 'simulated');
end $$;

-- Store a reusable card authorisation after a successful Paystack charge. Service only.
create or replace function public.save_payment_authorization(
  p_user uuid, p_email text, p_authorization_code text, p_signature text,
  p_brand text, p_last4 text, p_exp_month text, p_exp_year text, p_bank text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare pm uuid;
begin
  insert into public.payment_methods (user_id, provider, brand, last4, exp_month, exp_year, bank, signature, is_default)
  values (p_user, 'paystack', p_brand, p_last4, p_exp_month, p_exp_year, p_bank, p_signature,
          not exists (select 1 from public.payment_methods where user_id = p_user))
  on conflict (user_id, provider, signature) do update set exp_month = excluded.exp_month, exp_year = excluded.exp_year
  returning id into pm;
  insert into public.payment_method_secrets (payment_method_id, authorization_code, customer_email)
  values (pm, p_authorization_code, p_email)
  on conflict (payment_method_id) do update set authorization_code = excluded.authorization_code;
  return pm;
end $$;

create or replace function public.set_default_payment_method(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if not exists (select 1 from public.payment_methods where id = p_id and user_id = uid) then raise exception 'Not found'; end if;
  update public.payment_methods set is_default = (id = p_id) where user_id = uid;
end $$;

-- ---------------------------------------------------------------------------
-- Earnings and withdrawals
-- ---------------------------------------------------------------------------
create or replace function public.driver_wallet(uid uuid default auth.uid())
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  earned bigint;
  withdrawn_or_pending bigint;
begin
  if uid <> auth.uid() and not public.is_admin() then raise exception 'Not authorised'; end if;
  select coalesce(sum(net_kobo), 0) into earned from public.driver_earnings where driver_id = uid;
  select coalesce(sum(amount_kobo), 0) into withdrawn_or_pending from public.withdrawal_requests
   where driver_id = uid and status in ('pending', 'approved', 'paid');
  return jsonb_build_object(
    'today', (select jsonb_build_object('gross', coalesce(sum(gross_kobo), 0), 'net', coalesce(sum(net_kobo), 0), 'commission', coalesce(sum(commission_kobo), 0), 'trips', count(*))
              from public.driver_earnings where driver_id = uid and created_at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'),
    'week', (select jsonb_build_object('gross', coalesce(sum(gross_kobo), 0), 'net', coalesce(sum(net_kobo), 0), 'commission', coalesce(sum(commission_kobo), 0), 'trips', count(*))
              from public.driver_earnings where driver_id = uid and created_at >= date_trunc('week', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'),
    'month', (select jsonb_build_object('gross', coalesce(sum(gross_kobo), 0), 'net', coalesce(sum(net_kobo), 0), 'commission', coalesce(sum(commission_kobo), 0), 'trips', count(*))
              from public.driver_earnings where driver_id = uid and created_at >= date_trunc('month', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'),
    'all_time', (select jsonb_build_object('gross', coalesce(sum(gross_kobo), 0), 'net', coalesce(sum(net_kobo), 0), 'commission', coalesce(sum(commission_kobo), 0), 'trips', count(*))
              from public.driver_earnings where driver_id = uid),
    'completed_trips', (select count(*) from public.trips where driver_id = uid and status = 'completed'),
    'available_kobo', earned - withdrawn_or_pending,
    'pending_payout_kobo', (select coalesce(sum(amount_kobo), 0) from public.withdrawal_requests where driver_id = uid and status in ('pending', 'approved')),
    'paid_out_kobo', (select coalesce(sum(amount_kobo), 0) from public.withdrawal_requests where driver_id = uid and status = 'paid'),
    'daily', (select coalesce(jsonb_agg(x order by x.day), '[]') from (
                select (date_trunc('day', e.created_at at time zone 'Africa/Lagos'))::date as day, sum(e.net_kobo) as net, count(*) as trips
                from public.driver_earnings e where e.driver_id = uid and e.created_at > now() - interval '7 days' group by 1) x)
  );
end $$;

create or replace function public.request_withdrawal(p_amount_kobo bigint, p_bank_name text, p_account_number text, p_account_name text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  available bigint;
  wid uuid;
begin
  if not exists (select 1 from public.driver_profiles where user_id = uid and status in ('approved', 'suspended')) then
    raise exception 'Only registered drivers can withdraw';
  end if;
  perform 1 from public.driver_profiles where user_id = uid for update; -- serialise concurrent requests
  perform public.check_rate_limit('request_withdrawal', 5, 3600);
  if p_amount_kobo < 100000 then raise exception 'The minimum withdrawal is ₦1,000'; end if;
  available := (public.driver_wallet(uid) ->> 'available_kobo')::bigint;
  if p_amount_kobo > available then
    raise exception 'Insufficient balance. Available: ₦%', to_char(available / 100.0, 'FM999,999,990.00');
  end if;
  insert into public.withdrawal_requests (driver_id, amount_kobo, bank_name, account_number, account_name)
  values (uid, p_amount_kobo, trim(p_bank_name), trim(p_account_number), trim(p_account_name)) returning id into wid;
  perform public.notify_admins('withdrawal_request', 'New withdrawal request',
    (select full_name from public.profiles where id = uid) || ' requested ₦' || to_char(p_amount_kobo / 100.0, 'FM999,999,990.00'),
    jsonb_build_object('withdrawal_id', wid));
  return wid;
end $$;

-- ---------------------------------------------------------------------------
-- Ratings and support
-- ---------------------------------------------------------------------------
create or replace function public.submit_rating(p_trip_id uuid, p_score integer, p_comment text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
  ratee uuid;
  role public.app_role;
begin
  select * into t from public.trips where id = p_trip_id;
  if t.id is null or uid not in (t.passenger_id, t.driver_id) then raise exception 'Trip not found'; end if;
  if t.status <> 'completed' then raise exception 'You can rate a trip once it is completed'; end if;
  if uid = t.passenger_id then ratee := t.driver_id; role := 'passenger'; else ratee := t.passenger_id; role := 'driver'; end if;
  insert into public.ratings (trip_id, rater_id, ratee_id, rater_role, score, comment)
  values (t.id, uid, ratee, role, p_score, nullif(trim(p_comment), ''));
  if role = 'passenger' then
    update public.driver_profiles d set
      rating_avg = (select round(avg(score)::numeric, 2) from public.ratings where ratee_id = ratee and rater_role = 'passenger'),
      rating_count = (select count(*) from public.ratings where ratee_id = ratee and rater_role = 'passenger')
    where d.user_id = ratee;
  else
    update public.passenger_profiles pp set
      rating_avg = (select round(avg(score)::numeric, 2) from public.ratings where ratee_id = ratee and rater_role = 'driver'),
      rating_count = (select count(*) from public.ratings where ratee_id = ratee and rater_role = 'driver')
    where pp.user_id = ratee;
  end if;
exception when unique_violation then
  raise exception 'You have already rated this trip';
end $$;

create or replace function public.create_support_ticket(p_category text, p_subject text, p_message text, p_trip_id uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  tid uuid;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  perform public.check_rate_limit('create_support_ticket', 10, 3600);
  if p_trip_id is not null and not exists (select 1 from public.trips where id = p_trip_id and uid in (passenger_id, driver_id)) then
    raise exception 'Trip not found';
  end if;
  insert into public.support_tickets (user_id, trip_id, category, subject, message, priority)
  values (uid, p_trip_id, coalesce(p_category, 'general'), trim(p_subject), trim(p_message),
          case when p_category = 'safety' then 'urgent' else 'normal' end)
  returning id into tid;
  if p_category = 'safety' then
    perform public.notify_admins('safety_ticket', 'URGENT safety report', trim(p_subject), jsonb_build_object('ticket_id', tid));
  end if;
  return tid;
end $$;

create or replace function public.raise_dispute(p_trip_id uuid, p_reason text, p_description text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  tk uuid;
  did uuid;
begin
  if not exists (select 1 from public.trips where id = p_trip_id and uid in (passenger_id, driver_id)) then
    raise exception 'Trip not found';
  end if;
  tk := public.create_support_ticket('trip', 'Dispute: ' || left(p_reason, 120), coalesce(p_description, p_reason), p_trip_id);
  insert into public.disputes (trip_id, raised_by, ticket_id, reason, description)
  values (p_trip_id, uid, tk, p_reason, p_description) returning id into did;
  perform public.notify_admins('dispute', 'New dispute', p_reason, jsonb_build_object('dispute_id', did, 'trip_id', p_trip_id));
  return did;
exception when unique_violation then
  raise exception 'You already have an open dispute for this trip';
end $$;

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids));
$$;

-- ---------------------------------------------------------------------------
-- Trip status notifications
-- ---------------------------------------------------------------------------
create or replace function public.on_trip_status_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  dname text := (select split_part(full_name, ' ', 1) from public.profiles where id = new.driver_id);
  data jsonb := jsonb_build_object('trip_id', new.id);
begin
  if tg_op = 'INSERT' then
    perform public.notify_user(new.passenger_id, 'driver_accepted', 'Driver found',
      coalesce(dname, 'Your driver') || ' accepted your ride and is on the way.', data);
    perform public.notify_user(new.driver_id, 'new_trip', 'New trip', 'Head to ' || new.pickup_address || ' to pick up your passenger.', data);
    return new;
  end if;
  if new.status = old.status then return new; end if;
  case new.status
    when 'arrived' then
      perform public.notify_user(new.passenger_id, 'driver_arrived', 'Your driver has arrived', coalesce(dname, 'Your driver') || ' is waiting at the pickup point.', data);
    when 'in_progress' then
      perform public.notify_user(new.passenger_id, 'trip_started', 'Trip started', 'Your fare meter is running. Enjoy the ride!', data);
    when 'awaiting_payment' then
      perform public.notify_user(new.passenger_id, 'trip_completed', 'You have arrived',
        'Trip fare: ₦' || to_char(new.total_fare_kobo / 100.0, 'FM999,999,990.00') || '. Tap to pay.', data);
    when 'completed' then
      perform public.notify_user(new.driver_id, 'trip_completed', 'Trip completed', 'Payment received for your trip to ' || new.dropoff_address || '.', data);
    when 'cancelled' then
      if new.cancelled_by = new.passenger_id then
        perform public.notify_user(new.driver_id, 'ride_cancelled', 'Ride cancelled', 'The passenger cancelled this ride.', data);
      else
        perform public.notify_user(new.passenger_id, 'ride_cancelled', 'Ride cancelled', 'Your driver cancelled. Please request another ride.', data);
      end if;
    else null;
  end case;
  return new;
end $$;

create trigger trips_status_notify after insert or update of status on public.trips
for each row execute function public.on_trip_status_change();

-- ---------------------------------------------------------------------------
-- Developer simulation (guarded by app_settings.simulation_enabled and
-- restricted to demo accounts). Lets one tester play both sides.
-- ---------------------------------------------------------------------------
create or replace function public.assert_simulation()
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if not public.simulation_enabled() then
    raise exception 'Simulation mode is disabled on this server' using errcode = '42501';
  end if;
  return uid;
end $$;

-- Move the online demo drivers to random spots around a point (1–3 km).
create or replace function public.dev_place_demo_drivers(p_lat double precision, p_lng double precision)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_simulation();
  d record;
  n integer := 0;
  bearing double precision;
  dist double precision;
begin
  for d in
    select dp.user_id from public.driver_profiles dp join public.profiles p on p.id = dp.user_id
    where p.is_demo and dp.status = 'approved' and dp.user_id <> uid
      and not exists (select 1 from public.trips t where t.driver_id = dp.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
  loop
    bearing := radians(random() * 360);
    dist := 600 + random() * 2400;
    perform public.upsert_driver_location(d.user_id,
      p_lat + (dist * cos(bearing)) / 111320.0,
      p_lng + (dist * sin(bearing)) / (111320.0 * cos(radians(p_lat))), degrees(bearing), 0, 8);
    update public.driver_profiles set is_online = true, online_since = coalesce(online_since, now()) where user_id = d.user_id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Run driver actions on behalf of a demo driver.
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
    when 'start' then public.driver_start_trip(p_target)
    when 'ingest' then public.ingest_trip_locations(p_target, p_points, 'simulator')
    when 'end' then public.driver_end_trip(p_target)
  end;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);
  return result;
end $$;

-- Pending offers to demo drivers for the caller's own request.
create or replace function public.dev_pending_offers(p_request_id uuid)
returns table (offer_id uuid, driver_id uuid, driver_name text, expires_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_simulation();
begin
  return query
  select o.id, o.driver_id, p.full_name, o.expires_at
  from public.ride_offers o
  join public.ride_requests r on r.id = o.ride_request_id
  join public.profiles p on p.id = o.driver_id and p.is_demo
  where r.id = p_request_id and r.passenger_id = uid and o.status = 'pending' and o.expires_at > now();
end $$;
