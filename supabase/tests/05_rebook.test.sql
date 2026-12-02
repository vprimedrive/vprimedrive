-- Book a previous driver again (direct request, any distance) + passenger↔driver messages.
\set QUIET on
update public.app_settings set value = 'true' where key = 'simulation_enabled';
update public.app_settings set value = '"simulated"' where key = 'payments_mode';
update public.driver_profiles set is_online = false;
update public.driver_profiles set is_online = true where user_id in ('00000000-0000-4000-a000-000000000201', '00000000-0000-4000-a000-000000000202');
update public.trips set status = 'cancelled', cancelled_at = now() where status in ('accepted', 'arrived', 'in_progress');
update public.ride_requests set status = 'cancelled' where status = 'searching';
update public.ride_offers set status = 'cancelled' where status = 'pending';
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
values ('77777777-7777-4777-8777-777777777777', 'regular@example.com', 'authenticated', 'authenticated', '{"full_name":"Regular Rider"}'),
       ('88888888-8888-4888-8888-888888888888', 'stranger@example.com', 'authenticated', 'authenticated', '{"full_name":"Stranger Danger"}');

set role authenticated;
do $$
declare
  me uuid := '77777777-7777-4777-8777-777777777777';
  ngozi uuid := '00000000-0000-4000-a000-000000000202';
  musa uuid := '00000000-0000-4000-a000-000000000201';
  r jsonb; tid uuid; v jsonb; offer record; cid uuid; m jsonb; d record;
begin
  perform pg_temp.login(me);
  perform public.simulate_wallet_topup((public.create_wallet_topup(1000000) ->> 'id')::uuid);
  perform pg_temp.throws(format('select public.request_ride_direct(%L, 6.43, 3.42, ''A'', 6.45, 3.47, ''B'')', ngozi), 'ridden with before', 'rebook: only drivers you have ridden with');

  -- First ride with Ngozi
  r := public.request_ride(6.4281, 3.4216, 'Home', 6.4474, 3.4720, 'Office', p_preferred_driver_id => ngozi);
  perform pg_temp.login(ngozi);
  select * into offer from public.get_my_offers() limit 1;
  perform pg_temp.ok(offer.is_direct = false and offer.rides_together = 0, 'rebook: a normal request is not direct');
  tid := (public.respond_to_offer(offer.offer_id, true) ->> 'trip_id')::uuid;
  perform public.driver_mark_arrived(tid);
  v := public.driver_start_trip(tid);
  perform public.ingest_trip_locations(tid, (select jsonb_agg(jsonb_build_object('lat', 6.4281 + g.n * 0.00018, 'lng', 3.4216,
    't', floor(extract(epoch from (v #>> '{trip,started_at}')::timestamptz) * 1000)::bigint + g.n * 2000, 'speed', 10, 'accuracy', 5)) from generate_series(0, 14) as g(n)));
  perform public.driver_end_trip(tid);
  perform pg_temp.login(me);
  perform public.pay_trip_with_wallet(tid);

  -- Ngozi is now 40+ km away (Ikorodu) — too far for normal matching, fine for a direct booking
  perform pg_temp.login(ngozi);
  perform public.update_driver_location(6.6200, 3.5100);
  perform pg_temp.login(me);
  select * into d from public.get_my_past_drivers(6.4281, 3.4216) where driver_id = ngozi;
  perform pg_temp.ok(d.availability = 'online' and d.trips_together = 1 and d.distance_m > 20000, 'rebook: my past drivers shows Ngozi online and far away');
  r := public.request_ride_direct(ngozi, 6.4281, 3.4216, 'Home', 6.4474, 3.4720, 'Office');
  perform pg_temp.ok(r ->> 'status' = 'searching' and (r ->> 'direct')::boolean, 'rebook: a direct request reaches a far-away past driver');
  perform pg_temp.ok((select count(*) = 1 from public.ride_offers where ride_request_id = (r ->> 'ride_request_id')::uuid), 'rebook: only that driver is offered the ride');
  perform pg_temp.ok((select expires_at > now() + interval '90 seconds' from public.ride_offers where ride_request_id = (r ->> 'ride_request_id')::uuid), 'rebook: the driver gets longer to respond');

  perform pg_temp.login(ngozi);
  select * into offer from public.get_my_offers() limit 1;
  perform pg_temp.ok(offer.is_direct and offer.rides_together = 1, 'rebook: the driver sees it is a direct request from a past passenger');
  perform public.respond_to_offer(offer.offer_id, false);
  perform pg_temp.login(me);
  perform pg_temp.ok(public.get_ride_request_status((r ->> 'ride_request_id')::uuid) ->> 'status' = 'no_drivers', 'rebook: if they decline, the request ends instead of going to strangers');
  perform pg_temp.ok((select count(*) = 1 from public.ride_offers where ride_request_id = (r ->> 'ride_request_id')::uuid), 'rebook: no other drivers were offered the direct request');
  perform pg_temp.ok(exists (select 1 from public.notifications where user_id = me and type = 'direct_unavailable'), 'rebook: the passenger is told the driver can''t take it');

  -- Offline driver
  perform pg_temp.login(ngozi); perform public.driver_set_online(false); perform pg_temp.login(me);
  perform pg_temp.throws(format('select public.request_ride_direct(%L, 6.43, 3.42, ''A'', 6.45, 3.47, ''B'')', ngozi), 'offline', 'rebook: an offline driver gives a clear message');

  -- Chat
  cid := public.start_conversation(ngozi);
  perform pg_temp.ok(cid = public.start_conversation(ngozi), 'chat: one conversation per passenger and driver');
  m := public.send_chat_message(cid, 'Hi Ngozi, are you available for a ride to the office?', 'availability_check');
  perform pg_temp.throws(format('select public.send_chat_message(%L, ''x'', ''available'')', cid), 'Only drivers', 'chat: passengers can''t answer availability');
  perform pg_temp.login(ngozi);
  perform pg_temp.ok((select unread = 1 and last_kind = 'availability_check' from public.get_my_conversations() where conversation_id = cid), 'chat: the driver sees the unread availability question');
  perform pg_temp.ok(exists (select 1 from public.notifications where user_id = ngozi and type = 'message'), 'chat: the driver is notified');
  perform public.mark_conversation_read(cid);
  perform public.send_chat_message(cid, 'Yes, I can come in 10 minutes', 'available');
  perform pg_temp.ok(public.start_conversation(me) = cid, 'chat: the driver can open the chat from their side');
  perform pg_temp.login(me);
  perform pg_temp.ok((select unread = 1 and last_kind = 'available' from public.get_my_conversations() where conversation_id = cid), 'chat: the passenger gets the reply');
  perform pg_temp.ok((public.get_conversation(cid) ->> 'availability') = 'offline', 'chat: the chat header shows the driver''s live status');

  -- Strangers
  perform pg_temp.login('88888888-8888-4888-8888-888888888888');
  perform pg_temp.ok((select count(*) = 0 from public.messages where conversation_id = cid), 'chat: other users can''t read the messages');
  perform pg_temp.throws(format('select public.send_chat_message(%L, ''hello'')', cid), 'not found', 'chat: other users can''t post in the chat');
  perform pg_temp.throws(format('select public.start_conversation(%L)', ngozi), 'completed a WAKA trip', 'chat: you can only message people you''ve ridden with');
  perform pg_temp.throws('insert into public.messages (conversation_id, sender_id, body) values (gen_random_uuid(), auth.uid(), ''x'')', 'permission denied', 'chat: messages can only be sent through the app');
end $$;
reset role;
\echo 'all rebook tests passed'
