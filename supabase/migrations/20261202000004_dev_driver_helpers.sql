-- Developer simulation for testing the DRIVER side alone: a demo passenger
-- books a ride with the calling driver, and later pays for it. Refused unless
-- app_settings.simulation_enabled; only demo passengers are impersonated.

create or replace function public.dev_send_test_request()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_simulation();
  loc public.driver_locations;
  pax uuid;
  claims text := current_setting('request.jwt.claims', true);
  claim_sub text := current_setting('request.jwt.claim.sub', true);
  r jsonb;
  b double precision := radians(random() * 360);
begin
  if not public.is_approved_driver(uid) or not exists (select 1 from public.driver_profiles where user_id = uid and is_online) then
    raise exception 'Go online as an approved driver first';
  end if;
  select * into loc from public.driver_locations where driver_id = uid;
  if loc.driver_id is null then raise exception 'Your location is not known yet'; end if;
  select p.id into pax from public.profiles p
  where p.is_demo and p.id <> uid and p.account_status = 'active'
    and not exists (select 1 from public.admin_users a where a.user_id = p.id)
    and not exists (select 1 from public.driver_profiles d where d.user_id = p.id and d.status = 'approved')
    and not exists (select 1 from public.trips t where t.passenger_id = p.id and t.status in ('accepted', 'arrived', 'in_progress', 'awaiting_payment'))
    and not exists (select 1 from public.ride_requests q where q.passenger_id = p.id and q.status = 'searching')
  order by random() limit 1;
  if pax is null then raise exception 'All demo passengers are busy. Finish or cancel their trips first.'; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', pax, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pax::text, true);
  delete from public.rate_limits where user_id = pax and action = 'request_ride';
  r := public.request_ride(
    loc.lat + 0.006 * cos(b), loc.lng + 0.006 * sin(b), 'Demo pickup near you',
    loc.lat + 0.006 * cos(b) + 0.03 * cos(b + 1), loc.lng + 0.006 * sin(b) + 0.03 * sin(b + 1), 'Demo destination',
    null, null, null, uid);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);
  return r || jsonb_build_object('passenger_name', (select full_name from public.profiles where id = pax));
end $$;

create or replace function public.dev_passenger_pay(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_simulation();
  t public.trips;
  claims text := current_setting('request.jwt.claims', true);
  claim_sub text := current_setting('request.jwt.claim.sub', true);
  res jsonb;
  bal bigint;
begin
  select * into t from public.trips where id = p_trip_id;
  if t.id is null or t.driver_id <> uid then raise exception 'Trip not found'; end if;
  if t.status <> 'awaiting_payment' then raise exception 'This trip is not awaiting payment'; end if;
  if not exists (select 1 from public.profiles where id = t.passenger_id and is_demo) then
    raise exception 'Only demo passengers can be simulated';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.passenger_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', t.passenger_id::text, true);
  select balance_kobo into bal from public.wallets where user_id = t.passenger_id;
  if coalesce(bal, 0) >= t.total_fare_kobo then
    res := public.pay_trip_with_wallet(t.id);
  else
    res := public.simulate_payment((public.prepare_trip_payment(t.id) ->> 'id')::uuid, true);
  end if;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);
  return res;
end $$;

revoke execute on function public.dev_send_test_request(), public.dev_passenger_pay(uuid) from public, anon;
grant execute on function public.dev_send_test_request(), public.dev_passenger_pay(uuid) to authenticated;
