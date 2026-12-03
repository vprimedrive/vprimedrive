-- The passenger gets one "almost there" alert when the driver gets close to the pickup.
\set QUIET on
update public.app_settings set value = '"simulated"' where key = 'payments_mode';
update public.trips set status = 'cancelled', cancelled_at = now() where status in ('accepted', 'arrived', 'in_progress');
update public.ride_requests set status = 'cancelled' where status = 'searching';
update public.ride_offers set status = 'cancelled' where status = 'pending';
update public.driver_profiles set is_online = false;
update public.driver_profiles set is_online = true where user_id = '00000000-0000-4000-a000-000000000203';
select public.upsert_driver_location('00000000-0000-4000-a000-000000000203', 6.4500, 3.4400, null, null, null) \gset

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
  pax uuid := '00000000-0000-4000-a000-000000000104';
  drv uuid := '00000000-0000-4000-a000-000000000203';
  r jsonb; o record; tid uuid; n0 int;
begin
  perform pg_temp.login(pax);
  r := public.request_ride(6.4281, 3.4216, 'Pickup', 6.4474, 3.4720, 'Office', p_preferred_driver_id => drv);
  perform pg_temp.login(drv);
  select * into o from public.get_my_offers() limit 1;
  tid := (public.respond_to_offer(o.offer_id, true) ->> 'trip_id')::uuid;
  perform pg_temp.login(pax);
  n0 := (select count(*) from public.notifications where user_id = pax and type = 'driver_near');
  perform pg_temp.login(drv);
  perform public.update_driver_location(6.4400, 3.4300);  -- ~1.6 km away
  perform pg_temp.login(pax);
  perform pg_temp.ok((select count(*) = n0 from public.notifications where user_id = pax and type = 'driver_near'), 'near: no alert while the driver is still far');
  perform pg_temp.login(drv);
  perform public.update_driver_location(6.4310, 3.4230);  -- ~350 m away
  perform public.update_driver_location(6.4300, 3.4225);  -- closer again
  perform pg_temp.login(pax);
  perform pg_temp.ok((select count(*) = n0 + 1 from public.notifications where user_id = pax and type = 'driver_near'), 'near: exactly one alert when the driver gets close');
  perform pg_temp.ok((select count(*) = 0 from public.notifications where user_id = pax and type = 'driver_approaching' and created_at > now() - interval '1 minute'), 'near: only one alert, not two');
  perform pg_temp.ok((select title = 'Your driver is almost there' and body like '%1–2 minutes away%' from public.notifications where user_id = pax and type = 'driver_near' order by created_at desc limit 1), 'near: the alert tells the passenger to head out');
end $$;
reset role;
\echo 'driver near tests passed'
