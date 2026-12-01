-- WAKA database setup, part 2 of 2: demo data (accounts, trips, wallets). Password for all demo accounts: WAKA123!
-- Do NOT run this on a production database.

-- WAKA — demonstration data. Every account's password: WAKA123!
-- All seeded accounts are flagged is_demo so the developer simulator can act
-- on their behalf. Do NOT run this seed against a production database.

do $seed$
declare
  pw text := extensions.crypt('WAKA123!', extensions.gen_salt('bf'));
  u record;
begin
  for u in select * from (values
    ('00000000-0000-4000-a000-000000000001'::uuid, 'admin@waka.test',   'Adaeze Okafor',     '+2348010000001'),
    ('00000000-0000-4000-a000-000000000101'::uuid, 'chioma@waka.test',  'Chioma Eze',        '+2348010000101'),
    ('00000000-0000-4000-a000-000000000102'::uuid, 'tunde@waka.test',   'Tunde Bakare',      '+2348010000102'),
    ('00000000-0000-4000-a000-000000000103'::uuid, 'amaka@waka.test',   'Amaka Nwosu',       '+2348010000103'),
    ('00000000-0000-4000-a000-000000000104'::uuid, 'emeka@waka.test',   'Emeka Obi',         '+2348010000104'),
    ('00000000-0000-4000-a000-000000000105'::uuid, 'fatima@waka.test',  'Fatima Bello',      '+2348010000105'),
    ('00000000-0000-4000-a000-000000000201'::uuid, 'musa@waka.test',    'Musa Abdullahi',    '+2348010000201'),
    ('00000000-0000-4000-a000-000000000202'::uuid, 'ngozi@waka.test',   'Ngozi Adeyemi',     '+2348010000202'),
    ('00000000-0000-4000-a000-000000000203'::uuid, 'segun@waka.test',   'Segun Olawale',     '+2348010000203'),
    ('00000000-0000-4000-a000-000000000204'::uuid, 'kelechi@waka.test', 'Kelechi Uche',      '+2348010000204'),
    ('00000000-0000-4000-a000-000000000205'::uuid, 'bola@waka.test',    'Bola Ahmed',        '+2348010000205'),
    ('00000000-0000-4000-a000-000000000206'::uuid, 'ibrahim@waka.test', 'Ibrahim Sule',      '+2348010000206'),
    ('00000000-0000-4000-a000-000000000207'::uuid, 'yemi@waka.test',    'Yemi Alade',        '+2348010000207'),
    ('00000000-0000-4000-a000-000000000301'::uuid, 'dayo@waka.test',    'Dayo Ogunleye',     '+2348010000301')
  ) as t(id, email, full_name, phone)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token,
                            email_change_token_new, email_change, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, pw, now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', u.full_name, 'phone', u.phone),
            '', '', '', '', now() - interval '30 days', now())
    on conflict (id) do nothing;
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now())
    on conflict do nothing;
    update public.profiles set is_demo = true, onboarding_completed = true, phone_verified = true,
      created_at = now() - (interval '1 day' * (14 - (abs(hashtext(u.email)) % 14))), intended_mode = 'passenger'
    where id = u.id;
  end loop;
end $seed$;

-- Admin
insert into public.admin_users (user_id, admin_role) values ('00000000-0000-4000-a000-000000000001', 'super_admin') on conflict do nothing;
insert into public.user_roles (user_id, role) values ('00000000-0000-4000-a000-000000000001', 'admin') on conflict do nothing;

-- Settings
insert into public.app_settings (key, value, description) values
  ('simulation_enabled', 'true', 'Developer GPS/payment simulator. Turn OFF in production.'),
  ('payments_mode', '"simulated"', 'simulated = demo checkout; paystack = real Paystack (test or live keys).'),
  ('required_documents', '["profile_photo","government_id","drivers_license","vehicle_photo","insurance"]', 'Documents a driver must upload before submitting.'),
  ('support_phone', '"+234 800 000 0000"', 'Shown in Help & Support.'),
  ('emergency_number', '"112"', 'Nigeria emergency line shown in the SOS sheet.'),
  ('notifications', '{"push_enabled":true,"email_admin_alerts":false}', 'Notification channels.'),
  ('app', '{"name":"WAKA","tagline":"Move smarter. Pay fairly.","currency":"NGN"}', 'General application settings.'),
  ('wallet', '{"min_topup_kobo":10000,"max_topup_kobo":50000000,"min_withdrawal_kobo":100000}', 'Wallet funding and withdrawal limits.'),
  ('payouts', '{"auto_enabled":true,"auto_limit_kobo":5000000}', 'Automatic payouts: withdrawals up to the limit are paid without manual approval.')
on conflict (key) do nothing;

-- Service areas
insert into public.service_areas (id, name, city, center_lat, center_lng, radius_km) values
  ('00000000-0000-4000-b000-000000000001', 'Lagos Metro', 'Lagos', 6.5244, 3.3792, 60),
  ('00000000-0000-4000-b000-000000000002', 'Abuja FCT', 'Abuja', 9.0765, 7.3986, 40)
on conflict do nothing;

-- Fare configurations: platform default history (v1 → v2 active at ₦300/min)
-- and an Abuja-specific rate.
insert into public.fare_configurations (id, service_area_id, version, is_active, rate_per_minute_kobo, commission_bps,
  stationary_grace_seconds, cancellation_fee_kobo, notes, created_by, created_at) values
  ('00000000-0000-4000-c000-000000000001', null, 1, false, 25000, 1000, 90, 50000, 'Launch pricing', '00000000-0000-4000-a000-000000000001', now() - interval '40 days'),
  ('00000000-0000-4000-c000-000000000002', null, 2, true, 30000, 1000, 90, 50000, 'Default ₦300 per active driving minute', '00000000-0000-4000-a000-000000000001', now() - interval '20 days'),
  ('00000000-0000-4000-c000-000000000003', '00000000-0000-4000-b000-000000000002', 1, true, 25000, 1000, 90, 40000, 'Abuja introductory rate', '00000000-0000-4000-a000-000000000001', now() - interval '20 days')
on conflict do nothing;

-- Drivers: every verification status is represented.
insert into public.driver_profiles (user_id, status, residential_address, license_number, license_expiry, government_id_type,
  government_id_number, submitted_at, approved_at, rejection_reason, is_online, online_since, rating_avg, rating_count) values
  ('00000000-0000-4000-a000-000000000201', 'approved', '12 Adeola Odeku St, Victoria Island, Lagos', 'LAG-DL-449021', current_date + 700, 'NIN', '12345678901', now() - interval '35 days', now() - interval '34 days', null, true, now() - interval '1 hour', 4.86, 0),
  ('00000000-0000-4000-a000-000000000202', 'approved', '4 Admiralty Way, Lekki Phase 1, Lagos', 'LAG-DL-552310', current_date + 420, 'NIN', '22345678901', now() - interval '30 days', now() - interval '29 days', null, true, now() - interval '25 minutes', 4.92, 0),
  ('00000000-0000-4000-a000-000000000203', 'approved', '21 Allen Avenue, Ikeja, Lagos', 'LAG-DL-118734', current_date + 300, 'Voters Card', '32345678901', now() - interval '28 days', now() - interval '27 days', null, true, now() - interval '2 hours', 4.71, 0),
  ('00000000-0000-4000-a000-000000000204', 'pending_review', '9 Bode Thomas St, Surulere, Lagos', 'LAG-DL-903311', current_date + 900, 'NIN', '42345678901', now() - interval '1 day', null, null, false, null, 5, 0),
  ('00000000-0000-4000-a000-000000000205', 'rejected', '3 Herbert Macaulay Way, Yaba, Lagos', 'LAG-DL-220019', current_date + 200, 'NIN', '52345678901', now() - interval '6 days', null, 'Vehicle photo does not match the registration number.', false, null, 5, 0),
  ('00000000-0000-4000-a000-000000000206', 'suspended', '17 Awolowo Road, Ikoyi, Lagos', 'LAG-DL-771245', current_date + 500, 'NIN', '62345678901', now() - interval '60 days', now() - interval '59 days', 'Repeated passenger safety complaints under investigation.', false, null, 3.9, 0),
  ('00000000-0000-4000-a000-000000000207', 'incomplete', null, null, null, null, null, null, null, null, false, null, 5, 0),
  ('00000000-0000-4000-a000-000000000301', 'approved', '8 Ozumba Mbadiwe Ave, Victoria Island, Lagos', 'LAG-DL-660042', current_date + 800, 'NIN', '72345678901', now() - interval '25 days', now() - interval '24 days', null, false, null, 4.95, 0)
on conflict do nothing;

update public.profiles set intended_mode = 'driver', active_mode = 'driver'
 where id in ('00000000-0000-4000-a000-000000000201', '00000000-0000-4000-a000-000000000202', '00000000-0000-4000-a000-000000000203');
update public.profiles set intended_mode = 'driver'
 where id in ('00000000-0000-4000-a000-000000000204', '00000000-0000-4000-a000-000000000205', '00000000-0000-4000-a000-000000000206', '00000000-0000-4000-a000-000000000207');
update public.profiles set intended_mode = 'both' where id = '00000000-0000-4000-a000-000000000301';
update public.profiles set account_status = 'suspended', suspension_reason = 'Driver account under investigation'
 where id = '00000000-0000-4000-a000-000000000206';
insert into public.user_roles (user_id, role)
select user_id, 'driver' from public.driver_profiles where status in ('approved', 'suspended') on conflict do nothing;

insert into public.vehicles (driver_id, make, model, year, color, plate_number, category) values
  ('00000000-0000-4000-a000-000000000201', 'Toyota', 'Corolla', 2019, 'Silver', 'LND-482-KJ', 'economy'),
  ('00000000-0000-4000-a000-000000000202', 'Honda', 'Accord', 2021, 'Black', 'EKY-219-AB', 'comfort'),
  ('00000000-0000-4000-a000-000000000203', 'Toyota', 'Sienna', 2018, 'Blue', 'IKJ-730-GH', 'xl'),
  ('00000000-0000-4000-a000-000000000204', 'Kia', 'Rio', 2020, 'Red', 'SRL-118-DE', 'economy'),
  ('00000000-0000-4000-a000-000000000205', 'Hyundai', 'Elantra', 2017, 'White', 'YAB-904-CC', 'economy'),
  ('00000000-0000-4000-a000-000000000206', 'Lexus', 'ES 350', 2020, 'Grey', 'IKY-555-ZZ', 'executive'),
  ('00000000-0000-4000-a000-000000000301', 'Mercedes-Benz', 'C 300', 2022, 'White', 'VIC-101-VP', 'executive')
on conflict do nothing;

insert into public.driver_documents (driver_id, document_type, storage_path, status, expires_at)
select d.user_id, t.doc::public.document_type, d.user_id || '/' || t.doc || '.jpg',
       case d.status when 'approved' then 'approved' when 'suspended' then 'approved' when 'rejected' then (case when t.doc = 'vehicle_photo' then 'rejected' else 'approved' end) else 'pending' end::public.document_status,
       case when t.doc in ('drivers_license', 'insurance') then current_date + 365 end
from public.driver_profiles d
cross join (values ('profile_photo'), ('government_id'), ('drivers_license'), ('vehicle_photo'), ('insurance'), ('vehicle_ownership')) t(doc)
where d.status <> 'incomplete';

-- Driver positions (Lagos)
do $$ begin perform public.upsert_driver_location('00000000-0000-4000-a000-000000000201', 6.4300, 3.4210, 90, 0, 6); end $$;  -- Victoria Island
do $$ begin perform public.upsert_driver_location('00000000-0000-4000-a000-000000000202', 6.4475, 3.4710, 180, 0, 6); end $$; -- Lekki Phase 1
do $$ begin perform public.upsert_driver_location('00000000-0000-4000-a000-000000000203', 6.6018, 3.3515, 45, 9, 6); end $$;  -- Ikeja
do $$ begin perform public.upsert_driver_location('00000000-0000-4000-a000-000000000301', 6.4320, 3.4270, 0, 0, 6); end $$;   -- VI (offline)

-- Saved places
insert into public.saved_places (user_id, label, address, lat, lng) values
  ('00000000-0000-4000-a000-000000000101', 'Home', '15 Admiralty Way, Lekki Phase 1', 6.4474, 3.4720),
  ('00000000-0000-4000-a000-000000000101', 'Work', 'Civic Towers, Ozumba Mbadiwe Ave, Victoria Island', 6.4340, 3.4250),
  ('00000000-0000-4000-a000-000000000102', 'Home', '7 Opebi Road, Ikeja', 6.5960, 3.3580),
  ('00000000-0000-4000-a000-000000000102', 'Gym', 'Ikeja City Mall, Obafemi Awolowo Way', 6.6142, 3.3577);

-- Saved (tokenised) payment methods — display data only; no card numbers.
insert into public.payment_methods (user_id, brand, last4, exp_month, exp_year, bank, signature, is_default) values
  ('00000000-0000-4000-a000-000000000101', 'visa', '4081', '12', '2030', 'Test Bank', 'SIG_DEMO_CHIOMA', true),
  ('00000000-0000-4000-a000-000000000102', 'mastercard', '5060', '09', '2029', 'Test Bank', 'SIG_DEMO_TUNDE', true);

-- ---------------------------------------------------------------------------
-- Historical trips (last 14 days), with consistent payments and ledger.
-- ---------------------------------------------------------------------------
do $hist$
declare
  places jsonb := '[
    {"a":"Ikeja City Mall, Obafemi Awolowo Way","lat":6.6142,"lng":3.3577},
    {"a":"Murtala Muhammed Airport, Ikeja","lat":6.5774,"lng":3.3212},
    {"a":"Eko Hotel, Adetokunbo Ademola St, VI","lat":6.4262,"lng":3.4238},
    {"a":"The Palms Shopping Mall, Lekki","lat":6.4352,"lng":3.4510},
    {"a":"National Theatre, Iganmu","lat":6.4760,"lng":3.3710},
    {"a":"University of Lagos, Akoka","lat":6.5158,"lng":3.3896},
    {"a":"Lekki Conservation Centre","lat":6.4410,"lng":3.5350},
    {"a":"Tafawa Balewa Square, Lagos Island","lat":6.4472,"lng":3.4004},
    {"a":"Yaba Tech, Herbert Macaulay Way","lat":6.5180,"lng":3.3740},
    {"a":"Surulere, Adeniran Ogunsanya St","lat":6.4950,"lng":3.3550}
  ]';
  passengers uuid[] := array['00000000-0000-4000-a000-000000000101', '00000000-0000-4000-a000-000000000102',
                             '00000000-0000-4000-a000-000000000104', '00000000-0000-4000-a000-000000000105']::uuid[];
  drivers uuid[] := array['00000000-0000-4000-a000-000000000201', '00000000-0000-4000-a000-000000000202',
                          '00000000-0000-4000-a000-000000000203', '00000000-0000-4000-a000-000000000301']::uuid[];
  cfg public.fare_configurations;
  snap public.fare_snapshots;
  day integer;
  k integer;
  i integer := 0;
  p uuid; d uuid; vid uuid; rid uuid; tid uuid; pid uuid;
  a jsonb; b jsonb;
  started timestamptz;
  active bigint;
  stationary bigint;
  fb jsonb;
  outcome text;
begin
  perform setseed(0.42);
  select * into cfg from public.fare_configurations where id = '00000000-0000-4000-c000-000000000002';
  for day in reverse 13..0 loop
    for k in 1..(1 + floor(random() * 3))::int loop
      i := i + 1;
      p := passengers[1 + (i % 4)];
      d := drivers[1 + ((i * 3) % 4)];
      a := places -> (i % 10);
      b := places -> ((i * 7 + 3) % 10);
      if a = b then b := places -> ((i + 1) % 10); end if;
      select id into vid from public.vehicles where driver_id = d and is_active;
      started := date_trunc('day', now()) - make_interval(days => day) + make_interval(hours => 7 + floor(random() * 13)::int, mins => floor(random() * 60)::int);
      if started > now() - interval '40 minutes' then started := now() - interval '3 hours' - make_interval(mins => k * 20); end if;
      active := (6 + floor(random() * 34))::bigint * 60000 + floor(random() * 59000)::bigint;
      stationary := floor(random() * 240000)::bigint;
      outcome := case when i % 17 = 0 then 'cancelled' when i % 13 = 0 then 'failed_then_paid' else 'completed' end;

      insert into public.ride_requests (passenger_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
        est_distance_m, est_duration_s, est_fare_kobo, status, attempts, service_area_id, fare_configuration_id, created_at, search_expires_at)
      values (p, (a ->> 'lat')::float8, (a ->> 'lng')::float8, a ->> 'a', (b ->> 'lat')::float8, (b ->> 'lng')::float8, b ->> 'a',
        round(active / 1000.0 * 7.5)::int, (active / 1000)::int, public.metered_fare_kobo(active, cfg.rate_per_minute_kobo),
        (case when outcome = 'cancelled' then 'cancelled' else 'accepted' end)::public.ride_request_status, 1,
        '00000000-0000-4000-b000-000000000001', cfg.id, started - interval '8 minutes', started)
      returning id into rid;

      insert into public.ride_offers (ride_request_id, driver_id, status, pickup_distance_m, offered_at, expires_at, responded_at)
      values (rid, d, 'accepted', 400 + floor(random() * 2500)::int, started - interval '8 minutes', started - interval '7 minutes 30 seconds', started - interval '7 minutes 50 seconds');

      if outcome = 'cancelled' then
        insert into public.trips (ride_request_id, passenger_id, driver_id, vehicle_id, status, pickup_lat, pickup_lng, pickup_address,
          dropoff_lat, dropoff_lng, dropoff_address, accepted_at, cancelled_at, cancelled_by, cancel_reason, created_at)
        values (rid, p, d, vid, 'cancelled', (a ->> 'lat')::float8, (a ->> 'lng')::float8, a ->> 'a', (b ->> 'lat')::float8, (b ->> 'lng')::float8,
          b ->> 'a', started - interval '7 minutes', started - interval '3 minutes', p, 'Plans changed', started - interval '7 minutes')
        returning id into tid;
        snap := public.snapshot_from_config(cfg); snap.id := gen_random_uuid(); snap.trip_id := tid;
        insert into public.fare_snapshots select snap.*;
        continue;
      end if;

      insert into public.trips (ride_request_id, passenger_id, driver_id, vehicle_id, status, pickup_lat, pickup_lng, pickup_address,
        dropoff_lat, dropoff_lng, dropoff_address, accepted_at, arrived_at, started_at, ended_at, created_at)
      values (rid, p, d, vid, 'accepted', (a ->> 'lat')::float8, (a ->> 'lng')::float8, a ->> 'a', (b ->> 'lat')::float8, (b ->> 'lng')::float8,
        b ->> 'a', started - interval '7 minutes', started - interval '1 minute', started, started + make_interval(secs => (active + stationary) / 1000.0),
        started - interval '7 minutes')
      returning id into tid;
      snap := public.snapshot_from_config(cfg); snap.id := gen_random_uuid(); snap.trip_id := tid;
      insert into public.fare_snapshots select snap.*;
      fb := public.compute_fare_breakdown(active, 60000, snap);

      update public.trips set status = 'awaiting_payment', active_ms = active, stationary_ms = stationary,
        distance_m = round(active / 1000.0 * (6 + random() * 5)), waiting_ms = 60000,
        base_fare_kobo = (fb ->> 'base_fare_kobo')::bigint, metered_fare_kobo = (fb ->> 'metered_fare_kobo')::bigint,
        waiting_fee_kobo = (fb ->> 'waiting_fee_kobo')::bigint, booking_fee_kobo = (fb ->> 'booking_fee_kobo')::bigint,
        minimum_fare_applied = (fb ->> 'minimum_fare_applied')::boolean, total_fare_kobo = (fb ->> 'total_kobo')::bigint,
        current_fare_kobo = (fb ->> 'total_kobo')::bigint, commission_kobo = (fb ->> 'commission_kobo')::bigint,
        driver_earning_kobo = (fb ->> 'driver_earning_kobo')::bigint, accepted_points = ((active + stationary) / 3000)::int,
        is_flagged = (i = 9), flag_reasons = case when i = 9 then array['impossible_jump'] else '{}' end
      where id = tid;

      if outcome = 'failed_then_paid' then
        insert into public.payments (trip_id, passenger_id, amount_kobo, provider, reference, status, failure_reason, created_at)
        values (tid, p, (fb ->> 'total_kobo')::bigint, 'simulated', 'WAKA-SEED-F' || lpad(i::text, 4, '0'), 'pending', null, started + interval '40 minutes');
        perform public.finalize_payment('WAKA-SEED-F' || lpad(i::text, 4, '0'), false, null, '{"simulated":true}', 'Insufficient funds');
      end if;
      insert into public.payments (trip_id, passenger_id, amount_kobo, provider, reference, created_at)
      values (tid, p, (fb ->> 'total_kobo')::bigint, 'simulated', 'WAKA-SEED-' || lpad(i::text, 4, '0'), started + interval '41 minutes')
      returning id into pid;
      perform public.finalize_payment('WAKA-SEED-' || lpad(i::text, 4, '0'), true, (fb ->> 'total_kobo')::bigint, '{"simulated":true,"seed":true}', null, 'card');

      -- backdate the ledger to the trip time
      update public.payments set paid_at = started + make_interval(secs => (active + stationary) / 1000.0 + 60) where id = pid;
      update public.trips set completed_at = started + make_interval(secs => (active + stationary) / 1000.0 + 60) where id = tid;
      update public.driver_earnings set created_at = started + make_interval(secs => (active + stationary) / 1000.0 + 60) where trip_id = tid;
      update public.platform_commissions set created_at = started + make_interval(secs => (active + stationary) / 1000.0 + 60) where trip_id = tid;
      update public.transactions set created_at = started + make_interval(secs => (active + stationary) / 1000.0 + 60) where trip_id = tid;

      insert into public.ratings (trip_id, rater_id, ratee_id, rater_role, score, comment, created_at)
      values (tid, p, d, 'passenger', case when random() < 0.8 then 5 else 4 end,
              (array['Smooth ride, thank you!', 'Very professional driver.', null, 'Clean car and great music.', 'Arrived quickly.'])[1 + floor(random() * 5)::int],
              started + interval '1 hour');
      if random() < 0.7 then
        insert into public.ratings (trip_id, rater_id, ratee_id, rater_role, score, created_at)
        values (tid, d, p, 'driver', 5, started + interval '1 hour');
      end if;
    end loop;
  end loop;
end $hist$;

update public.driver_profiles d set
  rating_avg = coalesce((select round(avg(score)::numeric, 2) from public.ratings r where r.ratee_id = d.user_id and r.rater_role = 'passenger'), d.rating_avg),
  rating_count = (select count(*) from public.ratings r where r.ratee_id = d.user_id and r.rater_role = 'passenger');
update public.passenger_profiles pp set
  rating_avg = coalesce((select round(avg(score)::numeric, 2) from public.ratings r where r.ratee_id = pp.user_id and r.rater_role = 'driver'), pp.rating_avg),
  rating_count = (select count(*) from public.ratings r where r.ratee_id = pp.user_id and r.rater_role = 'driver');

-- ---------------------------------------------------------------------------
-- Live activity: Segun is driving Amaka right now (shows on the live map).
-- ---------------------------------------------------------------------------
do $live$
declare
  cfg public.fare_configurations;
  snap public.fare_snapshots;
  rid uuid; tid uuid;
begin
  select * into cfg from public.fare_configurations where id = '00000000-0000-4000-c000-000000000002';
  insert into public.ride_requests (passenger_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
    est_distance_m, est_duration_s, est_fare_kobo, status, attempts, service_area_id, fare_configuration_id)
  values ('00000000-0000-4000-a000-000000000103', 6.6018, 3.3515, 'Allen Avenue Roundabout, Ikeja', 6.5158, 3.3896,
    'University of Lagos, Akoka', 12400, 1680, 840000, 'accepted', 1, '00000000-0000-4000-b000-000000000001', cfg.id)
  returning id into rid;
  insert into public.ride_offers (ride_request_id, driver_id, status, pickup_distance_m, expires_at, responded_at)
  values (rid, '00000000-0000-4000-a000-000000000203', 'accepted', 300, now() - interval '10 minutes', now() - interval '12 minutes');
  insert into public.trips (id, ride_request_id, passenger_id, driver_id, vehicle_id, status, pickup_lat, pickup_lng, pickup_address,
    dropoff_lat, dropoff_lng, dropoff_address, accepted_at, arrived_at, started_at, waiting_ms, waiting_fee_kobo, meter_state,
    active_ms, distance_m, current_fare_kobo, last_lat, last_lng, last_point_at, meter_updated_at, accepted_points)
  values ('00000000-0000-4000-d000-000000000001', rid, '00000000-0000-4000-a000-000000000103', '00000000-0000-4000-a000-000000000203',
    (select id from public.vehicles where driver_id = '00000000-0000-4000-a000-000000000203'), 'accepted',
    6.6018, 3.3515, 'Allen Avenue Roundabout, Ikeja', 6.5158, 3.3896, 'University of Lagos, Akoka',
    now() - interval '12 minutes', now() - interval '9 minutes', now() - interval '8 minutes', 60000, 0, 'moving',
    430000, 3920, 215000, 6.5785, 3.3650, now() - interval '5 seconds', now() - interval '5 seconds', 160)
  returning id into tid;
  update public.trips set status = 'in_progress' where id = tid;
  snap := public.snapshot_from_config(cfg); snap.id := gen_random_uuid(); snap.trip_id := tid;
  insert into public.fare_snapshots select snap.*;
  perform public.upsert_driver_location('00000000-0000-4000-a000-000000000203', 6.5785, 3.3650, 200, 9.5, 6);
end $live$;

-- Withdrawals
insert into public.withdrawal_requests (driver_id, amount_kobo, bank_name, account_number, account_name, status, payout_reference, processed_by, processed_at, created_at) values
  ('00000000-0000-4000-a000-000000000201', 1500000, 'GTBank', '0123456789', 'Musa Abdullahi', 'paid', 'TRF-DEMO-0001', '00000000-0000-4000-a000-000000000001', now() - interval '3 days', now() - interval '4 days'),
  ('00000000-0000-4000-a000-000000000202', 1000000, 'Access Bank', '0987654321', 'Ngozi Adeyemi', 'pending', null, null, null, now() - interval '5 hours');
insert into public.transactions (user_id, withdrawal_id, type, direction, amount_kobo, description, created_at)
select driver_id, id, 'withdrawal', 'debit', amount_kobo, 'Payout to GTBank ••6789', processed_at from public.withdrawal_requests where status = 'paid';
-- Withdrawals are taken from the driver's wallet when requested.
do $$ begin
  perform public.wallet_post(driver_id, 'withdrawal', -amount_kobo, 'WD-' || id, 'Withdrawal to ' || bank_name || ' ••' || right(account_number, 4), p_withdrawal => id)
  from public.withdrawal_requests;
end $$;

-- Payout bank accounts for the approved demo drivers
insert into public.payout_accounts (user_id, bank_code, bank_name, account_number, account_name, verified) values
  ('00000000-0000-4000-a000-000000000201', '058', 'Guaranty Trust Bank', '0123456789', 'Musa Abdullahi', true),
  ('00000000-0000-4000-a000-000000000202', '044', 'Access Bank', '0987654321', 'Ngozi Adeyemi', true),
  ('00000000-0000-4000-a000-000000000203', '057', 'Zenith Bank', '1122334455', 'Segun Olawale', true),
  ('00000000-0000-4000-a000-000000000301', '50211', 'Kuda Bank', '2233445566', 'Dayo Ogunleye', true);

-- Funded passenger wallets (demo top-ups via simulated Paystack)
do $$
declare u record;
begin
  for u in select * from (values
    ('00000000-0000-4000-a000-000000000101'::uuid, 2500000), ('00000000-0000-4000-a000-000000000102'::uuid, 1000000),
    ('00000000-0000-4000-a000-000000000103'::uuid, 1500000), ('00000000-0000-4000-a000-000000000104'::uuid, 500000),
    ('00000000-0000-4000-a000-000000000105'::uuid, 2000000), ('00000000-0000-4000-a000-000000000301'::uuid, 1000000)) as t(id, amount)
  loop
    insert into public.wallet_topups (user_id, amount_kobo, provider, reference, created_at)
    values (u.id, u.amount, 'simulated', 'WAKATOP-SEED-' || right(u.id::text, 4), now() - interval '3 days');
    perform public.finalize_wallet_topup('WAKATOP-SEED-' || right(u.id::text, 4), true, u.amount, '{"simulated":true,"seed":true}', null, 'card');
  end loop;
end $$;

-- Support and disputes
insert into public.support_tickets (user_id, category, subject, message, status, priority, created_at) values
  ('00000000-0000-4000-a000-000000000102', 'payment', 'Charged twice?', 'I think my card was charged twice for yesterday''s trip.', 'open', 'high', now() - interval '6 hours'),
  ('00000000-0000-4000-a000-000000000204', 'driver_application', 'When will I be approved?', 'I uploaded all my documents yesterday.', 'in_progress', 'normal', now() - interval '20 hours'),
  ('00000000-0000-4000-a000-000000000105', 'general', 'Add Abuja airport as a saved place', 'Feature request: suggest airports automatically.', 'resolved', 'low', now() - interval '4 days');
update public.support_tickets set resolution = 'Thanks! Added to our roadmap.' where status = 'resolved';
insert into public.disputes (trip_id, raised_by, reason, description, status, created_at)
select t.id, t.passenger_id, 'Fare higher than expected', 'The driver took a longer route than the app suggested.', 'open', now() - interval '2 days'
from public.trips t where t.status = 'completed' order by t.completed_at desc offset 2 limit 1;

-- Welcome notifications (clear the noise generated while seeding history)
delete from public.notifications;
insert into public.notifications (user_id, type, title, body)
select id, 'welcome', 'Welcome to WAKA', 'Move smarter. Pay fairly. Fares are calculated automatically — no haggling.'
from public.profiles;
insert into public.notifications (user_id, type, title, body, data) values
  ('00000000-0000-4000-a000-000000000001', 'driver_registration', 'New driver application', 'Kelechi Uche submitted a driver application.', '{"driver_id":"00000000-0000-4000-a000-000000000204"}');

-- Audit trail for the seeded pricing change
insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after, created_at)
values ('00000000-0000-4000-a000-000000000001', 'fare_configuration.publish', 'fare_configuration', '00000000-0000-4000-c000-000000000002',
        '{"rate_per_minute_kobo":25000,"version":1}', '{"rate_per_minute_kobo":30000,"version":2}', now() - interval '20 days');
