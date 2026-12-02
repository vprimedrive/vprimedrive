-- Family & Friends: save up to 3 people, book rides for them, rider code safety.
\set QUIET on
update public.app_settings set value = 'true' where key = 'simulation_enabled';
update public.app_settings set value = '"simulated"' where key = 'payments_mode';
update public.driver_profiles set is_online = false;
update public.driver_profiles set is_online = true where user_id = '00000000-0000-4000-a000-000000000202';
select public.upsert_driver_location('00000000-0000-4000-a000-000000000202', 6.4300, 3.4220, null, null, null) \gset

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
create or replace function pg_temp.throws(sql text, pattern text, name text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm ~* pattern then raise notice 'ok - % (%)', name, sqlerrm; return; end if;
    raise exception 'FAIL: % — wrong error: %', name, sqlerrm;
  end;
  raise exception 'FAIL: % — no error raised', name;
end $$;

insert into auth.users (id, email, aud, role, raw_user_meta_data)
values ('66666666-6666-4666-8666-666666666666', 'parent@example.com', 'authenticated', 'authenticated', '{"full_name":"Parent Booker"}');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

set role authenticated;
do $$
declare
  parent uuid := '66666666-6666-4666-8666-666666666666';
  ngozi uuid := '00000000-0000-4000-a000-000000000202';
  kid jsonb; mum jsonb; r jsonb; oid uuid; tid uuid; v jsonb; code text; offer record;
begin
  perform pg_temp.login(parent);
  perform public.simulate_wallet_topup((public.create_wallet_topup(1000000) ->> 'id')::uuid);

  kid := public.save_trusted_contact(null, 'Ada Booker', '+2348011112222', 'child', false, 'Greenfield School');
  perform pg_temp.ok((kid ->> 'is_child')::boolean, 'family: a child contact is marked as a child');
  mum := public.save_trusted_contact(null, 'Mama Booker', '+2348033334444', 'parent');
  perform public.save_trusted_contact(null, 'Tobi Friend', null, 'friend');
  perform pg_temp.throws('select public.save_trusted_contact(null, ''Fourth Person'', null, ''friend'')', 'up to 3', 'family: at most 3 people can be saved');
  perform public.save_trusted_contact((mum ->> 'id')::uuid, 'Mama B.', '+2348033334444', 'parent');
  perform pg_temp.ok((select full_name = 'Mama B.' from public.trusted_contacts where id = (mum ->> 'id')::uuid), 'family: contacts can be edited');
  perform pg_temp.throws('insert into public.trusted_contacts (owner_id, full_name) values (auth.uid(), ''X'')', 'permission denied', 'family: contacts can only be changed through the app functions');
  insert into ids values ('kid', (kid ->> 'id')::uuid), ('mum', (mum ->> 'id')::uuid);

  -- Book for the child: pickup at home, drop at school
  r := public.request_ride_for_contact((kid ->> 'id')::uuid, 6.4281, 3.4216, 'Home, VI', 6.4474, 3.4720, 'Greenfield School, Lekki',
                                       p_preferred_driver_id => ngozi);
  code := r ->> 'rider_code';
  perform pg_temp.ok(r ->> 'status' = 'searching' and r ->> 'rider_name' = 'Ada Booker' and code ~ '^[0-9]{4}$', 'family: ride booked for a child returns a 4-digit pickup code');
  perform pg_temp.ok((select booked_for_other and rider_is_child and rider_name = 'Ada Booker' from public.ride_requests where id = (r ->> 'ride_request_id')::uuid),
    'family: the request records who is riding');

  -- The booker can book for another person (and themselves) at the same time
  r := public.request_ride_for_contact((mum ->> 'id')::uuid, 6.4290, 3.4230, 'Mama''s house', 6.4352, 3.4510, 'The Palms');
  perform pg_temp.ok(r ->> 'status' in ('searching', 'no_drivers'), 'family: can book for a second person at the same time');
  perform pg_temp.throws(format('select public.request_ride_for_contact(%L, 6.43, 3.42, ''A'', 6.45, 3.47, ''B'')', kid ->> 'id'), 'already has a ride', 'family: one active ride per person');

  -- Driver side
  perform pg_temp.login(ngozi);
  select * into offer from public.get_my_offers() where rider_name = 'Ada' limit 1;
  perform pg_temp.ok(offer.offer_id is not null and offer.rider_is_child and offer.rider_relationship = 'child', 'family: the driver''s request shows the child rider');
  tid := (public.respond_to_offer(offer.offer_id, true) ->> 'trip_id')::uuid;
  perform pg_temp.ok((select booked_for_other and rider_name = 'Ada Booker' and rider_phone = '+2348011112222' from public.trips where id = tid), 'family: the trip carries the rider''s name and phone');
  perform pg_temp.ok((select count(*) = 0 from public.rider_codes), 'family: drivers can never read the pickup code');
  perform public.driver_mark_arrived(tid);
  perform pg_temp.throws(format('select public.driver_start_trip(%L)', tid), '4-digit WAKA code', 'family: the trip cannot start without the code');
  perform pg_temp.throws(format('select public.driver_start_trip(%L, %L)', tid, case when code = '0000' then '1111' else '0000' end), '4-digit WAKA code', 'family: a wrong code is rejected');
  v := public.driver_start_trip(tid, code);
  perform pg_temp.ok(v #>> '{trip,status}' = 'in_progress' and (select rider_code_verified_at is not null from public.trips where id = tid), 'family: the right code starts the trip');
  perform public.ingest_trip_locations(tid, (select jsonb_agg(jsonb_build_object('lat', 6.4281 + g.n * 0.00018, 'lng', 3.4216,
    't', floor(extract(epoch from (v #>> '{trip,started_at}')::timestamptz) * 1000)::bigint + g.n * 2000, 'speed', 10, 'accuracy', 5)) from generate_series(0, 14) as g(n)));
  perform public.driver_end_trip(tid);

  -- The booker pays from their own wallet
  perform pg_temp.login(parent);
  perform pg_temp.ok((select count(*) = 2 from public.rider_codes), 'family: the booker can see their pickup codes');
  perform pg_temp.ok((public.get_my_context() ->> 'active_trip_id') is null, 'family: a family ride doesn''t take over the booker''s app');
  perform public.pay_trip_with_wallet(tid);
  perform pg_temp.ok((select status = 'completed' from public.trips where id = tid), 'family: the booker pays and the ride completes');

  -- Other users can't use someone else's contacts
  perform pg_temp.login('00000000-0000-4000-a000-000000000101');
  perform pg_temp.ok((select count(*) = 0 from public.trusted_contacts where owner_id = parent), 'family: contacts are private to their owner');
  perform pg_temp.throws(format('select public.request_ride_for_contact(%L, 6.43, 3.42, ''A'', 6.45, 3.47, ''B'')', kid ->> 'id'), 'not found', 'family: nobody else can book with your contacts');
end $$;
reset role;

-- The simulator can still play the demo driver for a family ride (code passed automatically)
set role authenticated;
do $$
declare
  fatima uuid := '00000000-0000-4000-a000-000000000105';
  c jsonb; r jsonb; o record; tid uuid; v jsonb;
begin
  perform pg_temp.login(fatima);
  perform public.dev_place_demo_drivers(6.4281, 3.4216);
  c := public.save_trusted_contact(null, 'Junior Bello', null, 'child');
  r := public.request_ride_for_contact((c ->> 'id')::uuid, 6.4281, 3.4216, 'Home', 6.4474, 3.4720, 'School');
  select * into o from public.dev_pending_offers((r ->> 'ride_request_id')::uuid) limit 1;
  tid := (public.dev_driver_act(o.driver_id, 'accept', o.offer_id) ->> 'trip_id')::uuid;
  perform public.dev_driver_act(o.driver_id, 'arrive', tid);
  v := public.dev_driver_act(o.driver_id, 'start', tid);
  perform pg_temp.ok(v #>> '{trip,status}' = 'in_progress', 'family: the demo simulator starts family rides with the code');
  perform pg_temp.throws(format('select public.delete_trusted_contact(%L)', c ->> 'id'), 'ride in progress', 'family: a person can''t be removed during their ride');
end $$ ;
reset role;
\echo 'all family tests passed'
