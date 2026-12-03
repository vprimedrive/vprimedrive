-- End-to-end backend tests for the WAKA journey. Numbers in the
-- test names refer to the test cases in the product specification (§16).
\set QUIET on
set client_min_messages = notice;

create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), false);
end $$;
create or replace function pg_temp.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', name; end if;
  raise notice 'ok - %', name;
end $$;
-- Expect a block of SQL to raise an exception whose message matches.
create or replace function pg_temp.throws(sql text, pattern text, name text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if sqlerrm ~* pattern then raise notice 'ok - % (%)', name, sqlerrm; return; end if;
    raise exception 'FAIL: % — wrong error: %', name, sqlerrm;
  end;
  raise exception 'FAIL: % — no error raised', name;
end $$;
-- Points for a trace: rows of (seconds, speed m/s) segments, one fix every 2 s,
-- heading north-east from (6.4281, 3.4216), starting at t0.
create or replace function pg_temp.trace(t0 timestamptz, segs float8[][]) returns jsonb language plpgsql as $$
declare
  pts jsonb := '[]';
  lat float8 := 6.4281; lng float8 := 3.4216;
  t timestamptz := t0;
  i int; j int; steps int; spd float8;
begin
  pts := pts || jsonb_build_object('lat', lat, 'lng', lng, 't', (extract(epoch from t) * 1000)::bigint, 'speed', 0, 'accuracy', 5);
  for i in 1..array_length(segs, 1) loop
    steps := (segs[i][1] / 2)::int; spd := segs[i][2];
    for j in 1..steps loop
      t := t + interval '2 seconds';
      lat := lat + (spd * 2 * cos(radians(45))) / 111320.0;
      lng := lng + (spd * 2 * sin(radians(45))) / (111320.0 * cos(radians(lat)));
      pts := pts || jsonb_build_object('lat', lat, 'lng', lng, 't', (extract(epoch from t) * 1000)::bigint, 'speed', spd, 'accuracy', 5);
    end loop;
  end loop;
  return pts;
end $$;

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
create or replace function pg_temp.id(key text) returns uuid language sql as $$ select v from ids where k = key $$;

-- Deterministic world: seeded drivers offline, except Musa (VI).
update public.driver_profiles set is_online = false;
update public.driver_profiles set is_online = true where user_id = '00000000-0000-4000-a000-000000000201';
select public.upsert_driver_location('00000000-0000-4000-a000-000000000201', 6.4300, 3.4210, null, null, null) \gset

insert into ids values
  ('admin', '00000000-0000-4000-a000-000000000001'),
  ('musa', '00000000-0000-4000-a000-000000000201'),
  ('chioma', '00000000-0000-4000-a000-000000000101'),
  ('kelechi', '00000000-0000-4000-a000-000000000204');

-- ---------------------------------------------------------------------------
-- 1. A passenger can register successfully
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, raw_user_meta_data)
values ('11111111-1111-4111-8111-111111111111', 'newrider@example.com', 'authenticated', 'authenticated', '{"full_name":"New Rider"}');
insert into ids values ('rider', '11111111-1111-4111-8111-111111111111');
set role authenticated;
do $$ begin
  perform pg_temp.login(pg_temp.id('rider'));
  perform public.complete_onboarding('New Rider', '+2348099990001', 'passenger');
  perform pg_temp.ok((select onboarding_completed and full_name = 'New Rider' from public.profiles where id = pg_temp.id('rider')),
    '1. passenger registration creates a profile and completes onboarding');
  perform pg_temp.ok(exists (select 1 from public.user_roles where user_id = pg_temp.id('rider') and role = 'passenger'),
    '1. new users receive the passenger role');
  perform pg_temp.ok((public.get_my_context() -> 'profile' ->> 'active_mode') = 'passenger', '1. context reports passenger mode');
end $$;

-- ---------------------------------------------------------------------------
-- 2. A driver can register successfully
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users (id, email, aud, role, raw_user_meta_data)
values ('22222222-2222-4222-8222-222222222222', 'newdriver@example.com', 'authenticated', 'authenticated', '{"full_name":"New Driver"}');
insert into ids values ('driver', '22222222-2222-4222-8222-222222222222');
set role authenticated;
do $$
declare d uuid := pg_temp.id('driver');
begin
  perform pg_temp.login(d);
  perform public.complete_onboarding('Nkem Driver', '+2348099990002', 'both');
  perform public.save_driver_application(jsonb_build_object(
    'residential_address', '1 Marina Road, Lagos Island', 'license_number', 'LAG-NEW-1', 'license_expiry', (current_date + 400)::text,
    'government_id_type', 'NIN', 'government_id_number', '99999999999',
    'vehicle', jsonb_build_object('make', 'Toyota', 'model', 'Camry', 'year', 2020, 'color', 'Grey', 'plate_number', 'lsd 123 xy', 'category', 'comfort')));
  perform pg_temp.throws('select public.submit_driver_application()', 'incomplete', '2. submission blocked until documents are uploaded');
  perform public.add_driver_document(x::public.document_type, d || '/' || x || '.jpg')
    from unnest(array['profile_photo', 'government_id', 'drivers_license', 'vehicle_photo', 'insurance']) x;
  perform pg_temp.throws(format('select public.add_driver_document(''other'', %L)', 'someone-else/file.jpg'), 'Invalid document path',
    '2. documents must be uploaded to the driver''s own folder');
  perform public.submit_driver_application();
  perform pg_temp.ok((select status = 'pending_review' from public.driver_profiles where user_id = d), '2. driver application submitted for review');
  perform pg_temp.ok((select plate_number = 'LSD 123 XY' from public.vehicles where driver_id = d), '2. vehicle registered with normalised plate');
end $$;

-- ---------------------------------------------------------------------------
-- 3. An unapproved driver cannot accept rides (or go online / enter driver mode)
-- ---------------------------------------------------------------------------
do $$ begin
  perform pg_temp.login(pg_temp.id('driver'));
  perform pg_temp.throws('select public.set_active_mode(''driver'')', 'unlocks once your application is approved', '3. driver mode locked before approval');
  perform pg_temp.throws('select public.driver_set_online(true, 6.45, 3.40)', 'Only approved drivers', '3. unapproved driver cannot go online');
  perform pg_temp.login(pg_temp.id('kelechi'));
  perform pg_temp.throws('select public.driver_set_online(true, 6.45, 3.40)', 'Only approved drivers', '3. seeded pending driver cannot go online');
end $$;

-- 21. Unauthorised users cannot access admin functionality
do $$ begin
  perform pg_temp.login(pg_temp.id('rider'));
  perform pg_temp.throws(format('select public.admin_review_driver(%L, ''approve'')', pg_temp.id('driver')), 'Not authorised', '21. passenger cannot approve drivers');
  perform pg_temp.throws('select public.admin_dashboard_stats()', 'Not authorised', '21. passenger cannot read admin stats');
  perform pg_temp.throws('select public.admin_publish_fare_configuration(''{"rate_per_minute_kobo":1}'')', 'Not authorised', '21. passenger cannot change fares');
  perform pg_temp.ok((select count(*) = 0 from public.audit_logs), '21. audit logs hidden from non-admins (RLS)');
  perform pg_temp.ok((select count(*) = 1 from public.profiles), '21. users only see their own profile row');
  perform pg_temp.ok((select count(*) = 0 from public.driver_documents), '21. passengers never see driver documents');
  perform pg_temp.throws('update public.trips set total_fare_kobo = 1', 'permission denied', '21. clients cannot write trips directly');
end $$;

-- Admin approves the new driver
do $$ begin
  perform pg_temp.login(pg_temp.id('admin'));
  perform pg_temp.throws(format('select public.admin_review_driver(%L, ''reject'')', pg_temp.id('driver')), 'reason is required', 'admin rejection requires a reason');
  perform public.admin_review_driver(pg_temp.id('driver'), 'approve');
  perform pg_temp.ok((select status = 'approved' from public.driver_profiles where user_id = pg_temp.id('driver')), 'admin approves a driver application');
  perform pg_temp.ok(exists (select 1 from public.audit_logs where action = 'driver.approve' and entity_id = pg_temp.id('driver')::text), 'approval is audit-logged');
end $$;

-- ---------------------------------------------------------------------------
-- 4. An approved driver can go online; mode switching works
-- ---------------------------------------------------------------------------
do $$ begin
  perform pg_temp.login(pg_temp.id('driver'));
  perform pg_temp.ok(exists (select 1 from public.notifications where user_id = pg_temp.id('driver') and type = 'driver_verification'), 'driver notified of verification result');
  perform public.set_active_mode('driver');
  perform public.driver_set_online(true, 6.4290, 3.4225);
  perform pg_temp.ok((select is_online from public.driver_profiles where user_id = pg_temp.id('driver')), '4. approved driver goes online');
  perform public.set_active_mode('passenger');
  perform pg_temp.ok((select not is_online from public.driver_profiles where user_id = pg_temp.id('driver')), '4. switching to passenger mode takes the driver offline');
  perform public.driver_set_online(true, 6.4290, 3.4225);
  perform pg_temp.ok((public.get_my_context() -> 'profile' ->> 'active_mode') = 'driver', '4. going online switches to driver mode');
end $$;

-- ---------------------------------------------------------------------------
-- 5. A passenger can discover nearby drivers
-- ---------------------------------------------------------------------------
do $$
declare n int;
begin
  perform pg_temp.login(pg_temp.id('rider'));
  select count(*) into n from public.nearby_drivers(6.4281, 3.4216) where driver_id in (pg_temp.id('driver'), pg_temp.id('musa'));
  perform pg_temp.ok(n = 2, '5. passenger sees both online drivers nearby');
  perform pg_temp.ok((select count(*) = 0 from public.nearby_drivers(9.0765, 7.3986)), '5. no drivers returned far away (Abuja)');
  perform pg_temp.ok((select count(*) = 0 from public.driver_locations), '5. raw driver locations hidden from passengers (RLS)');
  perform pg_temp.ok((select (estimate_ride(6.4281, 3.4216, 6.4474, 3.4720, 600, 5000) ->> 'est_fare_kobo')::bigint = 300000),
    '5. 10-minute estimate at the default rate is ₦3,000');
end $$;

-- 19. Administrators can change fare rates (and offer to 2 drivers at once for test 8)
do $$ begin
  perform pg_temp.login(pg_temp.id('admin'));
  perform public.admin_publish_fare_configuration('{"offer_batch_size": 2, "notes": "test: broadcast to two drivers"}');
  perform pg_temp.ok((select rate_per_minute_kobo = 30000 and offer_batch_size = 2 and version = 3 from public.fare_configurations where is_active and service_area_id is null),
    '19. publishing creates a new active version, keeping unspecified values (₦300/min)');
  perform pg_temp.ok((select count(*) = 1 from public.fare_configurations where is_active and service_area_id is null), '19. exactly one active default configuration');
end $$;

-- ---------------------------------------------------------------------------
-- 6, 7, 8. Request a ride; one driver accepts; a second cannot
-- ---------------------------------------------------------------------------
do $$
declare
  r jsonb;
  offer_musa uuid; offer_new uuid;
begin
  perform pg_temp.login(pg_temp.id('rider'));
  r := public.request_ride(6.4281, 3.4216, 'Eko Hotel, VI', 6.4474, 3.4720, 'Admiralty Way, Lekki', 600, 5000);
  perform pg_temp.ok(r ->> 'status' = 'searching', '6. passenger can request a ride');
  insert into ids values ('req1', (r ->> 'ride_request_id')::uuid);
  perform pg_temp.throws('select public.request_ride(6.4281, 3.4216, ''A'', 6.4474, 3.4720, ''B'')', 'already have an active ride request',
    '6. only one open request per passenger');

  perform pg_temp.login(pg_temp.id('musa'));
  select offer_id into offer_musa from public.get_my_offers() where ride_request_id = pg_temp.id('req1');
  perform pg_temp.login(pg_temp.id('driver'));
  select offer_id into offer_new from public.get_my_offers() where ride_request_id = pg_temp.id('req1');
  perform pg_temp.ok(offer_musa is not null and offer_new is not null, '6. request offered to the two nearest eligible drivers');

  perform pg_temp.login(pg_temp.id('musa'));
  r := public.respond_to_offer(offer_musa, true);
  perform pg_temp.ok((r ->> 'accepted')::boolean, '7. a driver can accept a ride');
  insert into ids values ('trip1', (r ->> 'trip_id')::uuid);

  perform pg_temp.login(pg_temp.id('driver'));
  perform pg_temp.throws(format('select public.respond_to_offer(%L, true)', offer_new), 'no longer available|already been taken',
    '8. a second driver cannot accept the same ride');
  perform pg_temp.ok((select count(*) = 0 from public.trips where ride_request_id = pg_temp.id('req1')), '8. losing driver cannot see the trip');
  perform pg_temp.login(pg_temp.id('rider'));
  perform pg_temp.ok((select count(*) = 1 and bool_and(driver_id = pg_temp.id('musa')) from public.trips where ride_request_id = pg_temp.id('req1')),
    '8. exactly one trip exists, assigned to the accepting driver');
end $$;

-- ---------------------------------------------------------------------------
-- 9. Passenger can track the assigned driver
-- ---------------------------------------------------------------------------
do $$
declare v jsonb;
begin
  perform pg_temp.login(pg_temp.id('musa'));
  perform public.update_driver_location(6.4285, 3.4218, 90, 5, 5);
  perform pg_temp.login(pg_temp.id('rider'));
  v := public.get_trip_view(pg_temp.id('trip1'));
  perform pg_temp.ok((v #>> '{driver_location,lat}')::float8 = 6.4285, '9. trip view exposes the live driver position');
  perform pg_temp.ok(v #>> '{vehicle,plate_number}' = 'LND-482-KJ' and v #>> '{driver,full_name}' = 'Musa Abdullahi', '9. passenger receives driver and vehicle details');
  perform pg_temp.ok((select count(*) = 1 from public.driver_locations where driver_id = pg_temp.id('musa')), '9. RLS lets the passenger read their driver''s location');
  perform pg_temp.ok(exists (select 1 from public.notifications where user_id = pg_temp.id('rider') and type in ('driver_approaching', 'driver_near')),
    '9. passenger notified that the driver is approaching');
  perform pg_temp.login(pg_temp.id('chioma'));
  perform pg_temp.throws(format('select public.get_trip_view(%L)', pg_temp.id('trip1')), 'not found', '9. other passengers cannot view the trip');
  perform pg_temp.ok((select count(*) = 0 from public.driver_locations where driver_id = pg_temp.id('musa')), '9. other passengers cannot read the driver location');
end $$;

-- A driver with an active trip cannot take another ride
do $$ begin
  perform pg_temp.login(pg_temp.id('chioma'));
  perform pg_temp.ok((select count(*) = 0 from public.nearby_drivers(6.4281, 3.4216) where driver_id = pg_temp.id('musa')),
    'busy drivers are not shown as available');
end $$;

-- ---------------------------------------------------------------------------
-- 10. Driver can start a trip
-- ---------------------------------------------------------------------------
do $$ begin
  perform pg_temp.login(pg_temp.id('rider'));
  perform pg_temp.throws(format('select public.driver_start_trip(%L)', pg_temp.id('trip1')), 'not found', '10. only the assigned driver can start the trip');
  perform pg_temp.login(pg_temp.id('musa'));
  perform public.driver_mark_arrived(pg_temp.id('trip1'));
  perform public.driver_start_trip(pg_temp.id('trip1'));
  perform pg_temp.ok((select status = 'in_progress' from public.trips where id = pg_temp.id('trip1')), '10. driver starts the trip');
end $$;

-- Pretend the trip started 30 minutes ago so we can replay a realistic trace.
reset role;
update public.trips set started_at = now() - interval '30 minutes' where id = (select v from ids where k = 'trip1');
set role authenticated;

-- ---------------------------------------------------------------------------
-- 11, 12, 13. Meter increases with movement, pauses when stationary, resumes
-- ---------------------------------------------------------------------------
do $$
declare
  t0 timestamptz := now() - interval '29 minutes';
  pts jsonb := pg_temp.trace(t0, array[[120, 10], [200, 0], [60, 10]]);
  m jsonb;
begin
  perform pg_temp.login(pg_temp.id('musa'));
  -- first 120 s moving: indices 0..60
  m := public.ingest_trip_locations(pg_temp.id('trip1'), jsonb_path_query_array(pts, '$[0 to 60]'));
  perform pg_temp.ok((m ->> 'active_ms')::bigint = 120000 and (m ->> 'current_fare_kobo')::bigint = 60000,
    '11. 120 s of movement = ₦600 at ₦300/min (got ' || (m ->> 'current_fare_kobo') || ' kobo)');
  perform pg_temp.ok(m ->> 'meter_state' = 'moving', '11. meter state is moving');

  -- stopped 40 s (traffic light): still inside the 90 s grace period
  m := public.ingest_trip_locations(pg_temp.id('trip1'), jsonb_path_query_array(pts, '$[61 to 80]'));
  perform pg_temp.ok((m ->> 'active_ms')::bigint = 160000 and m ->> 'meter_state' = 'grace', '12. a short stop does not interrupt the meter');

  -- rest of the 200 s stop: pauses after the grace period
  m := public.ingest_trip_locations(pg_temp.id('trip1'), jsonb_path_query_array(pts, '$[81 to 160]'));
  perform pg_temp.ok((m ->> 'active_ms')::bigint = 210000 and m ->> 'meter_state' = 'paused',
    '12. meter pauses after 90 s stationary (active ' || (m ->> 'active_ms') || ' ms)');

  -- duplicate delivery of the same batch is ignored
  m := public.ingest_trip_locations(pg_temp.id('trip1'), jsonb_path_query_array(pts, '$[150 to 160]'));
  perform pg_temp.ok((m ->> 'duplicates')::int = 11 and (m ->> 'active_ms')::bigint = 210000, '12. duplicate GPS events are ignored');

  -- moving again for 60 s
  m := public.ingest_trip_locations(pg_temp.id('trip1'), jsonb_path_query_array(pts, '$[161 to 190]'));
  perform pg_temp.ok((m ->> 'active_ms')::bigint = 270000 and m ->> 'meter_state' = 'moving', '13. meter resumes when movement continues');
  perform pg_temp.ok((m ->> 'current_fare_kobo')::bigint = 135000, '13. running fare is ₦1,350 for 270 s');

  -- a spoofed 20 km jump is rejected and flags the trip
  m := public.ingest_trip_locations(pg_temp.id('trip1'), jsonb_build_array(jsonb_build_object(
        'lat', 6.60, 'lng', 3.55, 't', (pts -> 190 ->> 't')::bigint + 2000, 'speed', 10, 'accuracy', 5)));
  perform pg_temp.ok((m ->> 'active_ms')::bigint = 270000 and (m ->> 'is_flagged')::boolean, 'impossible location jumps are rejected and flagged');
  -- a fix from the future is rejected
  m := public.ingest_trip_locations(pg_temp.id('trip1'), jsonb_build_array(jsonb_build_object(
        'lat', 6.4400, 'lng', 3.4300, 't', (extract(epoch from now() + interval '1 hour') * 1000)::bigint, 'speed', 10, 'accuracy', 5)));
  perform pg_temp.ok((m ->> 'active_ms')::bigint = 270000 and m -> 'flag_reasons' ? 'future_timestamp', 'manipulated future timestamps are rejected');

  perform pg_temp.login(pg_temp.id('rider'));
  perform pg_temp.throws(format('select public.ingest_trip_locations(%L, ''[]'')', pg_temp.id('trip1')), 'not found', 'passengers cannot submit GPS for the trip');
  perform pg_temp.ok((select current_fare_kobo = 135000 from public.trips where id = pg_temp.id('trip1')), 'passenger sees the same live fare as the driver');
end $$;

-- ---------------------------------------------------------------------------
-- 14. Final fare is calculated correctly (backend recompute)
-- ---------------------------------------------------------------------------
do $$
declare v jsonb;
begin
  perform pg_temp.login(pg_temp.id('musa'));
  v := public.driver_end_trip(pg_temp.id('trip1'));
  perform pg_temp.ok(v #>> '{trip,status}' = 'awaiting_payment', '14. ending the trip moves it to awaiting payment');
  perform pg_temp.ok((v #>> '{trip,active_ms}')::bigint = 270000, '14. recompute from stored fixes matches the live meter');
  perform pg_temp.ok((v #>> '{trip,total_fare_kobo}')::bigint = 135000, '14. final fare = (270 s ÷ 60) × ₦300 = ₦1,350');
  perform pg_temp.ok((v #>> '{breakdown,metered_fare_kobo}')::bigint = 135000 and (v #>> '{breakdown,commission_kobo}')::bigint = 13500,
    '14. passenger receives a transparent breakdown');
  perform pg_temp.ok((v #>> '{payment,amount_kobo}')::bigint = 135000 and v #>> '{payment,status}' = 'pending', '14. a payment request is created');
  perform pg_temp.ok((v #>> '{trip,distance_m}')::numeric between 1750 and 1850, '14. distance travelled recorded (~1.8 km)');
  perform pg_temp.throws(format('select public.driver_end_trip(%L)', pg_temp.id('trip1')), 'not in progress', '22. a finished trip cannot be ended again');
  perform pg_temp.throws(format('select public.ingest_trip_locations(%L, %L)', pg_temp.id('trip1'), '[{"lat":6.5,"lng":3.5,"t":1}]'), 'not in progress',
    '22. no GPS can be added after the trip ends');
end $$;

-- 22. Drivers cannot manipulate fares
do $$ begin
  perform pg_temp.login(pg_temp.id('musa'));
  perform pg_temp.throws(format('update public.trips set total_fare_kobo = 999999 where id = %L', pg_temp.id('trip1')), 'permission denied', '22. driver cannot edit the fare');
  perform pg_temp.throws(format('update public.payments set amount_kobo = 1 where trip_id = %L', pg_temp.id('trip1')), 'permission denied', '22. driver cannot edit the payment');
  perform pg_temp.throws('select public.finalize_payment(''x'', true)', 'permission denied', '22. clients cannot call payment settlement');
end $$;

-- ---------------------------------------------------------------------------
-- 15, 16, 17, 18. Payment, verification, driver earnings, commission
-- ---------------------------------------------------------------------------
do $$
declare
  pay jsonb;
  res jsonb;
begin
  perform pg_temp.login(pg_temp.id('rider'));
  perform pg_temp.throws(format('select public.request_ride(6.4281, 3.4216, %L, 6.4474, 3.4720, %L)', 'A', 'B'), 'awaiting payment',
    'passenger with an unpaid trip cannot request another ride');
  pay := public.prepare_trip_payment(pg_temp.id('trip1'));
  res := public.simulate_payment((pay ->> 'id')::uuid, false);
  perform pg_temp.ok(res ->> 'status' = 'failed', '15. a declined payment is recorded as failed');
  perform pg_temp.ok((select status = 'awaiting_payment' from public.trips where id = pg_temp.id('trip1')), '16. failed payment leaves the trip awaiting payment');
  pay := public.prepare_trip_payment(pg_temp.id('trip1'));
  perform pg_temp.ok(pay ->> 'status' = 'pending' and (pay ->> 'amount_kobo')::bigint = 135000, '15. retry creates a fresh payment attempt');
  res := public.simulate_payment((pay ->> 'id')::uuid, true);
  perform pg_temp.ok(res ->> 'status' = 'success', '15. passenger can complete a payment');
  perform pg_temp.ok((select status = 'completed' and completed_at is not null from public.trips where id = pg_temp.id('trip1')), '16. verified payment completes the trip');
  insert into ids values ('pay1', (pay ->> 'id')::uuid);
end $$;

reset role;
do $$
declare res jsonb;
begin
  perform pg_temp.ok(exists (select 1 from public.notifications n join public.admin_users a on a.user_id = n.user_id where n.type = 'suspicious_trip'),
    'admins notified of suspicious trip activity');
  res := public.finalize_payment((select reference from public.payments where id = pg_temp.id('pay1')), true, 135000);
  perform pg_temp.ok((res ->> 'already_processed')::boolean, '16. duplicate webhook/verification is idempotent');
  perform pg_temp.ok((select count(*) = 1 from public.driver_earnings where trip_id = pg_temp.id('trip1')), '16. earnings are recorded exactly once');
  perform pg_temp.ok((select net_kobo = 121500 and commission_kobo = 13500 and gross_kobo = 135000 from public.driver_earnings where trip_id = pg_temp.id('trip1')),
    '17. driver earns ₦1,215 (90%) of ₦1,350');
  perform pg_temp.ok((select amount_kobo = 13500 and commission_bps = 1000 from public.platform_commissions where trip_id = pg_temp.id('trip1')),
    '18. platform commission is ₦135 (10%)');
  perform pg_temp.ok(exists (select 1 from public.wallet_entries where user_id = pg_temp.id('musa') and entry_type = 'ride_earning' and amount_kobo = 121500),
    '17. driver''s share is credited to the driver''s wallet');
  perform pg_temp.ok((select sum(case when direction = 'debit' then amount_kobo else 0 end) = sum(case when direction = 'credit' then amount_kobo else 0 end)
                      from public.transactions where trip_id = pg_temp.id('trip1')), '18. ledger balances: passenger debit = driver credit + commission');
  -- Amount mismatch from a provider is never accepted
  insert into public.payments (trip_id, passenger_id, purpose, amount_kobo, provider, reference)
  values (pg_temp.id('trip1'), pg_temp.id('rider'), 'cancellation_fee', 50000, 'paystack', 'TEST-MISMATCH');
  res := public.finalize_payment('TEST-MISMATCH', true, 100);
  perform pg_temp.ok(res ->> 'reason' = 'amount_mismatch', 'payments with a mismatched amount are rejected');
end $$;
set role authenticated;

do $$
declare w jsonb;
begin
  perform pg_temp.login(pg_temp.id('rider'));
  perform public.submit_rating(pg_temp.id('trip1'), 5, 'Great');
  perform pg_temp.throws(format('select public.submit_rating(%L, 4)', pg_temp.id('trip1')), 'already rated', 'a trip can be rated once');
  perform pg_temp.throws(format('select public.simulate_payment(%L)', pg_temp.id('pay1')), 'already success', 'a settled payment cannot be re-run');
  perform pg_temp.login(pg_temp.id('musa'));
  w := public.driver_wallet();
  perform pg_temp.ok((w #>> '{today,net}')::bigint >= 121500, '17. earnings dashboard includes today''s trip');
  perform pg_temp.throws('select public.request_withdrawal(999999999, ''GTBank'', ''0123456789'', ''Musa'')', 'Insufficient balance', 'cannot withdraw more than the balance');
  perform pg_temp.ok((public.request_withdrawal(100000) ->> 'status') = 'paid', 'automatic payout (simulated) pays a small withdrawal instantly');
  perform pg_temp.ok(((public.driver_wallet()) ->> 'available_kobo')::bigint = (w ->> 'available_kobo')::bigint - 100000, 'withdrawal is debited from the wallet');
end $$;

-- ---------------------------------------------------------------------------
-- 20. Existing trips retain their original fare configuration
-- ---------------------------------------------------------------------------
do $$
declare
  r jsonb;
  oid uuid;
  tid uuid;
begin
  perform pg_temp.login(pg_temp.id('chioma'));
  r := public.request_ride(6.4281, 3.4216, 'Eko Hotel, VI', 6.4474, 3.4720, 'Admiralty Way, Lekki');
  perform pg_temp.login(pg_temp.id('driver'));
  select offer_id into oid from public.get_my_offers() where ride_request_id = (r ->> 'ride_request_id')::uuid;
  tid := (public.respond_to_offer(oid, true) ->> 'trip_id')::uuid;
  insert into ids values ('trip2', tid);

  perform pg_temp.login(pg_temp.id('admin'));
  perform public.admin_publish_fare_configuration('{"rate_per_minute_kobo": 50000, "notes": "test: ₦500/min"}');
  perform pg_temp.ok((select rate_per_minute_kobo = 50000 from public.fare_configurations where is_active and service_area_id is null), '19. new rate (₦500/min) is active for new trips');
  perform pg_temp.ok(exists (select 1 from public.audit_logs where action = 'fare_configuration.publish' and (after ->> 'rate_per_minute_kobo')::bigint = 50000),
    '19. fare changes are audit-logged with before/after');

  perform pg_temp.login(pg_temp.id('driver'));
  perform public.driver_start_trip(tid);
end $$;
reset role;
update public.trips set started_at = now() - interval '5 minutes' where id = (select v from ids where k = 'trip2');
set role authenticated;
do $$
declare v jsonb;
begin
  perform pg_temp.login(pg_temp.id('driver'));
  perform public.ingest_trip_locations(pg_temp.id('trip2'), pg_temp.trace(now() - interval '4 minutes', array[[60, 12]]));
  v := public.driver_end_trip(pg_temp.id('trip2'));
  perform pg_temp.ok((v #>> '{trip,total_fare_kobo}')::bigint = 30000,
    '20. trip accepted before the change is still charged ₦300/min (₦300 for 60 s), got ' || (v #>> '{trip,total_fare_kobo}'));
  perform pg_temp.ok((v #>> '{snapshot,rate_per_minute_kobo}')::bigint = 30000, '20. fare snapshot preserved the original rate');
  perform pg_temp.ok((public.estimate_ride(6.4281, 3.4216, 6.4474, 3.4720, 60, 700) ->> 'est_fare_kobo')::bigint = 50000, '20. new requests are quoted at the new rate');
end $$;

-- ---------------------------------------------------------------------------
-- Matching fallbacks: decline → next driver; nobody left → helpful status
-- ---------------------------------------------------------------------------
do $$
declare r jsonb; oid uuid; st jsonb;
begin
  perform pg_temp.login(pg_temp.id('chioma'));
  perform public.simulate_payment((public.prepare_trip_payment(pg_temp.id('trip2')) ->> 'id')::uuid);
  perform pg_temp.login(pg_temp.id('admin'));
  perform public.admin_publish_fare_configuration('{"offer_batch_size": 1, "rate_per_minute_kobo": 30000}');
  perform pg_temp.login(pg_temp.id('chioma'));
  r := public.request_ride(6.4281, 3.4216, 'Eko Hotel', 6.4474, 3.4720, 'Lekki');
  perform pg_temp.login(pg_temp.id('driver'));
  select offer_id into oid from public.get_my_offers();
  if oid is not null then
    perform public.respond_to_offer(oid, false);
  else
    perform pg_temp.login(pg_temp.id('musa'));
    select offer_id into oid from public.get_my_offers();
    perform public.respond_to_offer(oid, false);
  end if;
  perform pg_temp.login(pg_temp.id('chioma'));
  perform pg_temp.ok((select count(*) = 2 from public.ride_offers where ride_request_id = (r ->> 'ride_request_id')::uuid),
    'declined request is offered to the next driver');
end $$;
reset role;
update public.ride_offers set expires_at = now() - interval '1 second' where status = 'pending';
set role authenticated;
do $$
declare st jsonb;
begin
  perform pg_temp.login(pg_temp.id('chioma'));
  st := public.get_ride_request_status((select id from public.ride_requests where passenger_id = pg_temp.id('chioma') order by created_at desc limit 1));
  perform pg_temp.ok(st ->> 'status' = 'no_drivers', 'expired offers with no drivers left end in no_drivers (no infinite loading)');
  perform pg_temp.ok(exists (select 1 from public.notifications where user_id = pg_temp.id('chioma') and type = 'no_drivers'), 'passenger told no drivers are available');
end $$;

-- ---------------------------------------------------------------------------
-- Simulation guard rails
-- ---------------------------------------------------------------------------
do $$ begin
  perform pg_temp.login(pg_temp.id('rider'));
  perform pg_temp.throws(format('select public.dev_driver_act(%L, ''end'', %L)', pg_temp.id('driver'), pg_temp.id('trip1')), 'Only demo drivers',
    'the simulator cannot impersonate real (non-demo) drivers');
  perform pg_temp.throws(format('select public.dev_driver_act(%L, ''end'', %L)', pg_temp.id('musa'), pg_temp.id('trip2')), 'own trip',
    'the simulator only acts on the caller''s own trip');
end $$;
reset role;
update public.app_settings set value = 'false' where key = 'simulation_enabled';
update public.app_settings set value = '"paystack"' where key = 'payments_mode';
set role authenticated;
do $$ begin
  perform pg_temp.login(pg_temp.id('rider'));
  perform pg_temp.throws('select public.dev_place_demo_drivers(6.4, 3.4)', 'disabled', 'simulation is unavailable when switched off');
  perform pg_temp.throws(format('select public.simulate_payment(%L)', pg_temp.id('pay1')), 'disabled', 'no fake payment success in Paystack mode');
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- Admin analytics reflect the journey
-- ---------------------------------------------------------------------------
set role authenticated;
do $$
declare s jsonb;
begin
  perform pg_temp.login(pg_temp.id('admin'));
  s := public.admin_dashboard_stats();
  perform pg_temp.ok((s ->> 'completed_trips')::int > 10 and (s ->> 'platform_revenue_kobo')::bigint > 0, 'admin dashboard stats computed from data');
  perform pg_temp.ok((select count(*) = 14 from public.admin_daily_series(14)), 'admin daily series covers the requested range');
  perform pg_temp.ok(exists (select 1 from public.payments where id = pg_temp.id('pay1') and status = 'success'), 'completed transaction visible to the admin');
end $$;
reset role;
\echo 'all journey tests passed'
