-- Wallet: fund with Paystack (simulated here), pay rides from the wallet,
-- driver receives fare − commission, withdraw, reversals, refunds.
\set QUIET on
update public.app_settings set value = 'true' where key = 'simulation_enabled';
update public.app_settings set value = '"simulated"' where key = 'payments_mode';
update public.app_settings set value = '{"auto_enabled":true,"auto_limit_kobo":5000000}' where key = 'payouts';
update public.driver_profiles set is_online = false;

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
create or replace function pg_temp.bal(uid uuid) returns bigint language sql as $$ select balance_kobo from public.wallets where user_id = uid $$;

-- New passenger with an empty wallet, and a fresh approved driver near VI.
insert into auth.users (id, email, aud, role, raw_user_meta_data)
values ('33333333-3333-4333-8333-333333333333', 'walletrider@example.com', 'authenticated', 'authenticated', '{"full_name":"Wallet Rider"}');
update public.driver_profiles set is_online = true where user_id = '00000000-0000-4000-a000-000000000202';
select public.upsert_driver_location('00000000-0000-4000-a000-000000000202', 6.4300, 3.4220, null, null, null) \gset

set role authenticated;
do $$
declare
  rider uuid := '33333333-3333-4333-8333-333333333333';
  ngozi uuid := '00000000-0000-4000-a000-000000000202';
  top jsonb; r jsonb; tid uuid; v jsonb; res jsonb; t0 bigint; pts jsonb := '[]'; i int;
  ngozi_before bigint;
begin
  perform pg_temp.login(rider);
  perform pg_temp.ok(pg_temp.bal(rider) = 0, 'wallet: every new user gets an empty wallet');
  perform pg_temp.throws('select public.create_wallet_topup(500)', 'between', 'wallet: top-ups below the minimum are refused');

  -- Fund ₦5,000
  top := public.create_wallet_topup(500000);
  perform pg_temp.ok(top ->> 'status' = 'pending' and top ->> 'provider' = 'simulated', 'wallet: top-up created as pending');
  res := public.simulate_wallet_topup((top ->> 'id')::uuid);
  perform pg_temp.ok(res ->> 'status' = 'success' and pg_temp.bal(rider) = 500000, 'wallet: funding credits the wallet (₦5,000)');
  perform pg_temp.throws(format('select public.simulate_wallet_topup(%L)', top ->> 'id'), 'already success', 'wallet: a top-up cannot be credited twice');
  perform pg_temp.ok((public.get_my_wallet() ->> 'total_funded_kobo')::bigint = 500000, 'wallet: dashboard shows total funded');
  perform pg_temp.throws('select public.finalize_wallet_topup(''x'', true)', 'permission denied', 'wallet: clients cannot settle top-ups');
  perform pg_temp.throws('update public.wallets set balance_kobo = 999999999', 'permission denied', 'wallet: clients cannot edit balances');

  -- Ride
  r := public.request_ride(6.4281, 3.4216, 'Eko Hotel', 6.4474, 3.4720, 'Lekki', p_preferred_driver_id => ngozi);
  perform pg_temp.login(ngozi);
  ngozi_before := pg_temp.bal(ngozi);
  tid := (public.respond_to_offer((select offer_id from public.get_my_offers() limit 1), true) ->> 'trip_id')::uuid;
  perform public.driver_mark_arrived(tid);
  v := public.driver_start_trip(tid);
  t0 := floor(extract(epoch from (v #>> '{trip,started_at}')::timestamptz) * 1000)::bigint;
  for i in 0..15 loop pts := pts || jsonb_build_object('lat', 6.4281 + i * 0.00018, 'lng', 3.4216, 't', t0 + i * 2000, 'speed', 10, 'accuracy', 5); end loop;
  perform public.ingest_trip_locations(tid, pts);
  v := public.driver_end_trip(tid);
  perform pg_temp.ok((v #>> '{trip,total_fare_kobo}')::bigint = 15000, 'wallet: 30 s ride costs ₦150 (got ' || (v #>> '{trip,total_fare_kobo}') || ', active ' || (v #>> '{trip,active_ms}') || ', rate ' || (v #>> '{snapshot,rate_per_minute_kobo}') || ')');

  -- Pay from the wallet
  perform pg_temp.login(rider);
  res := public.pay_trip_with_wallet(tid);
  perform pg_temp.ok(res ->> 'status' = 'success' and (res ->> 'balance_kobo')::bigint = 485000, 'wallet: ride paid from wallet (₦5,000 → ₦4,850)');
  perform pg_temp.ok((select status = 'completed' from public.trips where id = tid), 'wallet: wallet payment completes the trip');
  perform pg_temp.ok((select provider = 'wallet' and status = 'success' from public.payments where trip_id = tid), 'wallet: payment recorded with provider = wallet');
  perform pg_temp.throws(format('select public.pay_trip_with_wallet(%L)', tid), 'already paid', 'wallet: a ride cannot be paid twice');
  perform pg_temp.login(ngozi);
  perform pg_temp.ok(pg_temp.bal(ngozi) = ngozi_before + 13500, 'wallet: driver wallet credited ₦135 (90% of ₦150)');
end $$;

-- Insufficient funds: an expensive trip
reset role;
do $$
declare snap public.fare_snapshots;
begin
  insert into public.ride_requests (id, passenger_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address, status, fare_configuration_id)
  values ('44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333', 6.43, 3.42, 'A', 6.45, 3.47, 'B', 'accepted', (select id from public.fare_configurations where is_active and service_area_id is null));
  insert into public.trips (id, ride_request_id, passenger_id, driver_id, status, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
    total_fare_kobo, commission_kobo, driver_earning_kobo, active_ms)
  values ('55555555-5555-4555-8555-555555555555', '44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333',
    '00000000-0000-4000-a000-000000000202', 'awaiting_payment', 6.43, 3.42, 'A', 6.45, 3.47, 'B', 1800000, 180000, 1620000, 3600000);
  snap := public.snapshot_from_config((select f from public.fare_configurations f where is_active and service_area_id is null));
  snap.id := gen_random_uuid(); snap.trip_id := '55555555-5555-4555-8555-555555555555';
  insert into public.fare_snapshots select snap.*;
  insert into public.payments (trip_id, passenger_id, amount_kobo, provider, reference) values ('55555555-5555-4555-8555-555555555555', '33333333-3333-4333-8333-333333333333', 1800000, 'simulated', 'WAKA-BIGTRIP');
end $$;
set role authenticated;
do $$
declare rider uuid := '33333333-3333-4333-8333-333333333333';
begin
  perform pg_temp.login(rider);
  perform pg_temp.throws('select public.pay_trip_with_wallet(''55555555-5555-4555-8555-555555555555'')', 'Insufficient wallet balance', 'wallet: cannot pay more than the balance');
  perform pg_temp.ok(pg_temp.bal(rider) = 485000 and (select status = 'pending' from public.payments where reference = 'WAKA-BIGTRIP'), 'wallet: failed wallet payment changes nothing');
  perform public.simulate_wallet_topup((public.create_wallet_topup(1500000) ->> 'id')::uuid);
  perform public.pay_trip_with_wallet('55555555-5555-4555-8555-555555555555');
  perform pg_temp.ok(pg_temp.bal(rider) = 185000, 'wallet: after topping up, the ₦18,000 ride is paid (₦19,850 → ₦1,850)');
end $$;

-- Withdrawals
do $$
declare
  ngozi uuid := '00000000-0000-4000-a000-000000000202';
  w jsonb; bal0 bigint;
begin
  perform pg_temp.login(ngozi);
  bal0 := pg_temp.bal(ngozi);
  perform pg_temp.throws('select public.request_withdrawal(50000)', 'minimum withdrawal', 'withdraw: below minimum refused');
  perform pg_temp.throws(format('select public.request_withdrawal(%s)', bal0 + 100), 'Insufficient balance', 'withdraw: cannot exceed wallet balance');
  perform pg_temp.throws(format('select public.wallet_post(%L, ''adjustment'', 100, ''x'', ''x'')', ngozi), 'permission denied', 'wallet: clients cannot post wallet entries');
end $$;
reset role;
-- (wallet_post is service-only; grant was revoked — verify and credit as service)
do $$ begin perform public.wallet_post('00000000-0000-4000-a000-000000000202', 'adjustment', 6000000, 'TEST-TOPUP-NGOZI', 'test credit'); end $$;
set role authenticated;
do $$
declare
  ngozi uuid := '00000000-0000-4000-a000-000000000202';
  w jsonb; bal0 bigint; wid uuid;
begin
  perform pg_temp.login(ngozi);
  bal0 := pg_temp.bal(ngozi);
  w := public.request_withdrawal(5500000);
  wid := (w ->> 'id')::uuid;
  perform pg_temp.ok(w ->> 'status' = 'pending' and pg_temp.bal(ngozi) = bal0 - 5500000, 'withdraw: large request is held for approval and debited (held) from the wallet');
  perform pg_temp.throws(format('select public.authorize_payout(%L)', wid), 'needs approval', 'withdraw: drivers cannot self-approve above the auto-payout limit');
  perform pg_temp.login('00000000-0000-4000-a000-000000000001');
  perform public.admin_process_withdrawal(wid, 'reject', 'Bank details look wrong');
  perform pg_temp.login(ngozi);
  perform pg_temp.ok(pg_temp.bal(ngozi) = bal0, 'withdraw: rejected withdrawal returns the money to the wallet');
  w := public.request_withdrawal(200000);
  perform pg_temp.ok(w ->> 'status' = 'paid' and pg_temp.bal(ngozi) = bal0 - 200000, 'withdraw: small withdrawal paid automatically (simulated transfer)');
  perform pg_temp.ok(exists (select 1 from public.notifications where user_id = ngozi and type = 'withdrawal_status' and title = 'Withdrawal paid'), 'withdraw: driver notified of payout');
end $$;

-- Paystack transfer completion (service side) and failure reversal
reset role;
do $$
declare
  ngozi uuid := '00000000-0000-4000-a000-000000000202';
  wid uuid; bal0 bigint; ref text;
begin
  update public.app_settings set value = '"paystack"' where key = 'payments_mode';
  perform set_config('request.jwt.claims', json_build_object('sub', ngozi)::text, false);
  perform set_config('request.jwt.claim.sub', ngozi::text, false);
  bal0 := (select balance_kobo from public.wallets where user_id = ngozi);
  wid := (public.request_withdrawal(300000) ->> 'id')::uuid;
  perform pg_temp.ok((select status = 'pending' and provider = 'paystack' from public.withdrawal_requests where id = wid), 'payout: paystack-mode withdrawal waits for the transfer');
  perform pg_temp.ok((public.authorize_payout(wid) ->> 'account_number') = '0987654321', 'payout: driver may trigger an automatic transfer within the limit');
  ref := (select transfer_reference from public.withdrawal_requests where id = wid);
  perform public.withdrawal_mark_processing(wid, 'TRF_test123');
  perform public.complete_withdrawal_transfer(ref, false, 'Account not found');
  perform pg_temp.ok((select status = 'failed' from public.withdrawal_requests where id = wid) and (select balance_kobo from public.wallets where user_id = ngozi) = bal0,
    'payout: failed transfer marks the withdrawal failed and refunds the wallet');
  perform pg_temp.ok((public.complete_withdrawal_transfer(ref, true) ->> 'already_processed')::boolean, 'payout: webhook retries are idempotent');
  wid := (public.request_withdrawal(300000) ->> 'id')::uuid;
  perform public.complete_withdrawal_transfer((select transfer_reference from public.withdrawal_requests where id = wid), true);
  perform pg_temp.ok((select status = 'paid' from public.withdrawal_requests where id = wid) and (select balance_kobo from public.wallets where user_id = ngozi) = bal0 - 300000,
    'payout: successful transfer marks the withdrawal paid');
  update public.app_settings set value = '"simulated"' where key = 'payments_mode';
end $$;

-- Refunds
set role authenticated;
do $$
declare
  rider uuid := '33333333-3333-4333-8333-333333333333';
  tid uuid := '55555555-5555-4555-8555-555555555555';
  did uuid; bal0 bigint;
begin
  perform pg_temp.login(rider);
  bal0 := pg_temp.bal(rider);
  did := public.raise_dispute(tid, 'Driver took a longer route');
  perform pg_temp.login('00000000-0000-4000-a000-000000000001');
  perform pg_temp.throws(format('select public.authorize_card_refund(%L, 100000)', did), 'refund it to the WAKA wallet', 'refund: wallet-paid trips are refunded to the wallet, not a card');
  perform public.admin_decide_dispute(did, 'resolved', 'Partial refund for detour', 300000, 'wallet');
  perform pg_temp.login(rider);
  perform pg_temp.ok(pg_temp.bal(rider) = bal0 + 300000, 'refund: ₦3,000 refunded instantly to the passenger wallet');
  perform pg_temp.ok((select refunded_kobo = 300000 from public.payments where trip_id = tid and status = 'success'), 'refund: payment shows the refunded amount');
  perform pg_temp.login('00000000-0000-4000-a000-000000000001');
  perform pg_temp.ok(public.admin_adjust_wallet(rider, -5000, 'Goodwill reversal test') = bal0 + 295000, 'admin: wallet adjustments are applied and audited');
  perform pg_temp.ok(exists (select 1 from public.audit_logs where action = 'wallet.adjust'), 'admin: adjustment in audit log');
  perform pg_temp.ok((public.admin_wallet_stats() ->> 'total_wallet_balance_kobo')::bigint > 0, 'admin: wallet stats available');
  perform pg_temp.login(rider);
  perform pg_temp.throws(format('select public.admin_adjust_wallet(%L, 100000000, ''free money'')', rider), 'Not authorised', 'admin: passengers cannot adjust wallets');
  perform pg_temp.ok((select count(*) = 0 from public.wallet_entries where user_id <> rider), 'wallet: users only see their own wallet history');
end $$;
reset role;

-- Ledger integrity: every wallet's balance equals the sum of its entries.
do $$ begin
  perform pg_temp.ok(not exists (
    select 1 from public.wallets w
    where w.balance_kobo <> coalesce((select sum(amount_kobo) from public.wallet_entries e where e.user_id = w.user_id), 0)),
    'ledger: every wallet balance equals the sum of its entries');
end $$;
\echo 'all wallet tests passed'
