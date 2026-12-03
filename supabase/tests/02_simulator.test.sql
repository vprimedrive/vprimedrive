-- The developer simulator lets one tester (a demo passenger) play the demo
-- driver's side of a journey. Every call goes through the same RPCs.
\set QUIET on
update public.app_settings set value = 'true' where key = 'simulation_enabled';
update public.app_settings set value = '"simulated"' where key = 'payments_mode';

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

set role authenticated;
do $$
declare
  fatima uuid := '00000000-0000-4000-a000-000000000105';
  n int; r jsonb; o record; tid uuid; v jsonb; pts jsonb := '[]'; t0 bigint; i int;
begin
  perform pg_temp.login(fatima);
  -- Abuja: far from the seeded Lagos drivers until the simulator moves them.
  perform pg_temp.ok((select count(*) = 0 from public.nearby_drivers(9.0579, 7.4951)), 'sim: no drivers in Abuja initially');
  n := public.dev_place_demo_drivers(9.0579, 7.4951);
  perform pg_temp.ok(n >= 2 and (select count(*) >= 2 from public.nearby_drivers(9.0579, 7.4951)), 'sim: demo drivers placed around the tester');
  r := public.request_ride(9.0579, 7.4951, 'Wuse 2, Abuja', 9.0765, 7.3986, 'Jabi Lake Mall, Abuja');
  perform pg_temp.ok((r #>> '{estimate,rate_per_minute_kobo}')::bigint = 25000, 'sim: Abuja uses its own service-area rate (₦250/min)');
  select * into o from public.dev_pending_offers((r ->> 'ride_request_id')::uuid) limit 1;
  tid := (public.dev_driver_act(o.driver_id, 'accept', o.offer_id) ->> 'trip_id')::uuid;
  perform pg_temp.ok(tid is not null, 'sim: demo driver accepts on the tester''s behalf');
  perform public.dev_driver_act(o.driver_id, 'arrive', tid);
  v := public.dev_driver_act(o.driver_id, 'start', tid);
  t0 := floor(extract(epoch from (v #>> '{trip,started_at}')::timestamptz) * 1000)::bigint;
  for i in 0..14 loop
    pts := pts || jsonb_build_object('lat', 9.0579 + i * 0.00018, 'lng', 7.4951, 't', t0 + i * 2000, 'speed', 10, 'accuracy', 5);
  end loop;
  v := public.dev_driver_act(o.driver_id, 'ingest', tid, pts);
  perform pg_temp.ok((v ->> 'active_ms')::bigint = 28000, 'sim: simulated GPS drives the meter (28 s)');
  v := public.dev_driver_act(o.driver_id, 'end', tid);
  perform pg_temp.ok((v #>> '{trip,total_fare_kobo}')::bigint = 11667, 'sim: 28 s at ₦250/min = ₦116.67');
  perform pg_temp.ok((select bool_and(source = 'simulator') from public.trip_locations where trip_id = tid), 'sim: simulated fixes are labelled');
  perform public.simulate_payment((v #>> '{payment,id}')::uuid);
  perform pg_temp.ok((select status = 'completed' from public.trips where id = tid), 'sim: full journey completes with a simulated payment');
  perform pg_temp.ok(auth.uid() = fatima, 'sim: caller identity restored after impersonation');
end $$;
reset role;
\echo 'all simulator tests passed'

-- Views must not widen access (security_invoker)
set role authenticated;
do $$ begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000105","role":"authenticated"}', false);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000105', false);
  if (select count(*) from public.v_trips where passenger_id <> '00000000-0000-4000-a000-000000000105') > 0 then raise exception 'FAIL: v_trips leaked'; end if;
  if (select count(*) from public.v_passengers) <> 1 then raise exception 'FAIL: v_passengers leaked'; end if;
  if (select count(*) from public.v_audit_logs) <> 0 then raise exception 'FAIL: v_audit_logs leaked'; end if;
  raise notice 'ok - views respect RLS for non-admins';
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}', false);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000001', false);
  if (select count(*) from public.v_drivers) < 8 then raise exception 'FAIL: admin should see all drivers'; end if;
  raise notice 'ok - admins see everything through the views';
end $$;
reset role;

-- Driver-side solo testing
update public.app_settings set value = 'true' where key = 'simulation_enabled';
update public.app_settings set value = '"simulated"' where key = 'payments_mode';
set role authenticated;
do $$
declare
  musa uuid := '00000000-0000-4000-a000-000000000201';
  r jsonb; o record; tid uuid; v jsonb; t0 bigint; pts jsonb := '[]'; i int; before bigint; res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', musa, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', musa::text, false);
  if (select count(*) from public.trips where driver_id = musa and status in ('accepted','arrived','in_progress')) = 0 then
    perform public.driver_set_online(true, 6.4300, 3.4210);
    r := public.dev_send_test_request();
    if r ->> 'status' <> 'searching' or auth.uid() <> musa then raise exception 'FAIL: test request not created / identity not restored'; end if;
    select * into o from public.get_my_offers() limit 1;
    if o.offer_id is null then raise exception 'FAIL: driver did not receive the test request'; end if;
    raise notice 'ok - sim: driver can send themselves a test ride request';
    tid := (public.respond_to_offer(o.offer_id, true) ->> 'trip_id')::uuid;
    perform public.driver_mark_arrived(tid);
    v := public.driver_start_trip(tid);
    t0 := floor(extract(epoch from (v #>> '{trip,started_at}')::timestamptz) * 1000)::bigint;
    for i in 0..10 loop pts := pts || jsonb_build_object('lat', 6.43 + i * 0.00018, 'lng', 3.42, 't', t0 + i * 2000, 'speed', 10, 'accuracy', 5); end loop;
    perform public.ingest_trip_locations(tid, pts, 'simulator');
    perform public.driver_end_trip(tid);
    before := (select balance_kobo from public.wallets where user_id = musa);
    res := public.dev_passenger_pay(tid);
    if res ->> 'status' <> 'success' then raise exception 'FAIL: demo passenger payment %', res; end if;
    if (select balance_kobo from public.wallets where user_id = musa) <= before then raise exception 'FAIL: driver wallet not credited'; end if;
    raise notice 'ok - sim: demo passenger pays and the driver wallet is credited';
  end if;
end $$;
reset role;

create or replace function pg_temp.throws(sql text, pattern text, name text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm ~* pattern then raise notice 'ok - % (%)', name, sqlerrm; return; end if;
    raise exception 'FAIL: % — wrong error: %', name, sqlerrm;
  end;
  raise exception 'FAIL: % — no error raised', name;
end $$;
grant execute on function pg_temp.throws(text, text, text) to authenticated;

-- Approach simulation: the passenger can drive their demo driver towards the pickup, nobody else can.
update public.trips set status = 'cancelled', cancelled_at = now() where passenger_id = '00000000-0000-4000-a000-000000000105' and status in ('accepted', 'arrived', 'in_progress');
update public.ride_requests set status = 'cancelled' where passenger_id = '00000000-0000-4000-a000-000000000105' and status = 'searching';
update public.ride_offers set status = 'cancelled' where status = 'pending';
update public.driver_profiles set is_online = false where user_id in (select id from public.profiles where not is_demo);
set role authenticated;
do $$
declare
  fatima uuid := '00000000-0000-4000-a000-000000000105';
  r jsonb; o record; tid uuid; d uuid;
begin
  perform pg_temp.login(fatima);
  perform public.dev_place_demo_drivers(6.4281, 3.4216);
  r := public.request_ride(6.4281, 3.4216, 'Home', 6.4474, 3.4720, 'Office');
  select * into o from public.dev_pending_offers((r ->> 'ride_request_id')::uuid) limit 1;
  d := o.driver_id;
  tid := (public.dev_driver_act(d, 'accept', o.offer_id) ->> 'trip_id')::uuid;
  perform public.dev_move_demo_driver(d, 6.4290, 3.4230, 90);
  perform pg_temp.ok((select abs(lat - 6.4290) < 1e-6 and abs(lng - 3.4230) < 1e-6 from public.driver_locations where driver_id = d), 'sim: passenger can drive the demo driver to the pickup');
  perform pg_temp.login('00000000-0000-4000-a000-000000000101');
  perform pg_temp.throws(format('select public.dev_move_demo_driver(%L, 6.43, 3.42)', d), 'own trip', 'sim: other users cannot move that driver');
  perform pg_temp.login(fatima);
  perform pg_temp.throws(format('select public.dev_move_demo_driver(%L, 6.43, 3.42)', (select user_id from public.driver_profiles where user_id <> d limit 1)), 'demo drivers|own trip', 'sim: drivers not on your trip cannot be moved');
end $$;
reset role;
-- Leave nothing behind for the next test files: no open trips, no placed demo drivers online.
update public.trips set status = 'cancelled', cancelled_at = now() where status in ('accepted', 'arrived', 'in_progress');
update public.ride_requests set status = 'cancelled' where status = 'searching';
update public.ride_offers set status = 'cancelled' where status = 'pending';
update public.driver_profiles set is_online = false;
\echo 'approach simulation tests passed'
