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
