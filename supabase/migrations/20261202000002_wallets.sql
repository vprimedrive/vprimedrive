-- WAKA wallet: every user (passenger or driver) has one Naira wallet.
--   Passengers fund it with Paystack and pay rides from it.
--   Drivers receive their share of every paid ride (fare − platform commission)
--   into it and withdraw to their bank (automatic Paystack Transfers or manual).
-- All balance changes go through wallet_post(), which locks the wallet row,
-- refuses negative balances and is idempotent per (reference, type, user).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  balance_kobo bigint not null default 0 check (balance_kobo >= 0),
  currency text not null default 'NGN',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.wallet_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  entry_type public.wallet_entry_type not null,
  amount_kobo bigint not null check (amount_kobo <> 0), -- signed: + credit, − debit
  balance_after_kobo bigint not null check (balance_after_kobo >= 0),
  reference text not null,
  description text not null,
  trip_id uuid references public.trips (id),
  payment_id uuid references public.payments (id),
  withdrawal_id uuid references public.withdrawal_requests (id),
  topup_id uuid,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (reference, entry_type, user_id)
);
create index wallet_entries_user_idx on public.wallet_entries (user_id, created_at desc);

create table public.wallet_topups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount_kobo bigint not null check (amount_kobo > 0),
  provider text not null check (provider in ('paystack', 'simulated')),
  reference text not null unique,
  status public.payment_status not null default 'pending',
  payment_method_id uuid references public.payment_methods (id),
  authorization_url text,
  channel text,
  provider_response jsonb,
  failure_reason text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index wallet_topups_user_idx on public.wallet_topups (user_id, created_at desc);
create trigger wallet_topups_updated_at before update on public.wallet_topups for each row execute function public.set_updated_at();

-- Where a driver's withdrawals are paid. recipient_code is Paystack's transfer recipient.
create table public.payout_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  bank_code text not null,
  bank_name text not null,
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name text not null,
  recipient_code text,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger payout_accounts_updated_at before update on public.payout_accounts for each row execute function public.set_updated_at();

alter table public.withdrawal_requests
  add column provider text not null default 'manual' check (provider in ('manual', 'paystack', 'simulated')),
  add column bank_code text,
  add column transfer_code text,
  add column transfer_reference text unique,
  add column failure_reason text;

alter table public.payments drop constraint payments_provider_check;
alter table public.payments add constraint payments_provider_check check (provider in ('paystack', 'simulated', 'wallet'));
alter table public.payments add column refund_reference text;

-- ---------------------------------------------------------------------------
-- Core posting function (internal)
-- ---------------------------------------------------------------------------
create or replace function public.wallet_post(
  p_user uuid, p_type public.wallet_entry_type, p_amount_kobo bigint, p_reference text, p_description text,
  p_trip uuid default null, p_payment uuid default null, p_withdrawal uuid default null, p_topup uuid default null)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  bal bigint;
  existing bigint;
begin
  if p_amount_kobo = 0 then
    select balance_kobo into bal from public.wallets where user_id = p_user;
    return coalesce(bal, 0);
  end if;
  insert into public.wallets (user_id) values (p_user) on conflict do nothing;
  select balance_kobo into bal from public.wallets where user_id = p_user for update;
  -- Idempotency: the same event can never move money twice.
  select balance_after_kobo into existing from public.wallet_entries
   where reference = p_reference and entry_type = p_type and user_id = p_user;
  if found then return bal; end if;
  if bal + p_amount_kobo < 0 then
    raise exception 'Insufficient wallet balance (available ₦%)', to_char(bal / 100.0, 'FM999,999,990.00')
      using errcode = 'P0001', hint = 'insufficient_funds';
  end if;
  update public.wallets set balance_kobo = bal + p_amount_kobo, updated_at = now() where user_id = p_user;
  insert into public.wallet_entries (user_id, entry_type, amount_kobo, balance_after_kobo, reference, description,
                                     trip_id, payment_id, withdrawal_id, topup_id, created_by)
  values (p_user, p_type, p_amount_kobo, bal + p_amount_kobo, p_reference, p_description,
          p_trip, p_payment, p_withdrawal, p_topup, auth.uid());
  return bal + p_amount_kobo;
end $$;

-- Every profile gets a wallet.
create or replace function public.create_wallet_for_profile()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.wallets (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger profiles_create_wallet after insert on public.profiles for each row execute function public.create_wallet_for_profile();
insert into public.wallets (user_id) select id from public.profiles on conflict do nothing;

-- Driver's share of every settled payment lands in their wallet.
create or replace function public.credit_driver_wallet()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pay public.payments;
begin
  select * into pay from public.payments where id = new.payment_id;
  if new.net_kobo > 0 then
    perform public.wallet_post(new.driver_id,
      case when pay.purpose = 'cancellation_fee' then 'cancellation_fee_earning' else 'ride_earning' end::public.wallet_entry_type,
      new.net_kobo, pay.reference,
      case when pay.purpose = 'cancellation_fee' then 'Cancellation fee earnings' else 'Ride earnings (after ' || coalesce((select (commission_bps / 100.0)::text from public.platform_commissions where payment_id = new.payment_id), '') || '% commission)' end,
      new.trip_id, new.payment_id);
  end if;
  return new;
end $$;
create trigger driver_earnings_credit_wallet after insert on public.driver_earnings for each row execute function public.credit_driver_wallet();

-- ---------------------------------------------------------------------------
-- Wallet: read
-- ---------------------------------------------------------------------------
create or replace function public.get_my_wallet()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  return jsonb_build_object(
    'balance_kobo', coalesce((select balance_kobo from public.wallets where user_id = uid), 0),
    'currency', 'NGN',
    'total_funded_kobo', (select coalesce(sum(amount_kobo), 0) from public.wallet_entries where user_id = uid and entry_type = 'topup'),
    'total_spent_kobo', (select coalesce(-sum(amount_kobo), 0) from public.wallet_entries where user_id = uid and entry_type in ('ride_payment', 'cancellation_fee_payment')),
    'total_earned_kobo', (select coalesce(sum(amount_kobo), 0) from public.wallet_entries where user_id = uid and entry_type in ('ride_earning', 'cancellation_fee_earning')),
    'total_withdrawn_kobo', (select coalesce(-sum(amount_kobo), 0) from public.wallet_entries where user_id = uid and entry_type = 'withdrawal')
                          - (select coalesce(sum(amount_kobo), 0) from public.wallet_entries where user_id = uid and entry_type = 'withdrawal_reversal'),
    'payout_account', (select to_jsonb(a) - 'recipient_code' from public.payout_accounts a where a.user_id = uid),
    'settings', jsonb_build_object(
      'min_topup_kobo', coalesce((public.get_setting('wallet') ->> 'min_topup_kobo')::bigint, 10000),
      'max_topup_kobo', coalesce((public.get_setting('wallet') ->> 'max_topup_kobo')::bigint, 50000000),
      'min_withdrawal_kobo', coalesce((public.get_setting('wallet') ->> 'min_withdrawal_kobo')::bigint, 100000),
      'auto_payouts', coalesce((public.get_setting('payouts') ->> 'auto_enabled')::boolean, false),
      'auto_payout_limit_kobo', coalesce((public.get_setting('payouts') ->> 'auto_limit_kobo')::bigint, 0)));
end $$;

-- ---------------------------------------------------------------------------
-- Funding (top-ups)
-- ---------------------------------------------------------------------------
create or replace function public.create_wallet_topup(p_amount_kobo bigint, p_payment_method_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  mn bigint := coalesce((public.get_setting('wallet') ->> 'min_topup_kobo')::bigint, 10000);
  mx bigint := coalesce((public.get_setting('wallet') ->> 'max_topup_kobo')::bigint, 50000000);
  mode text := coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated');
  t public.wallet_topups;
begin
  perform public.check_rate_limit('create_wallet_topup', 20, 3600);
  if p_amount_kobo < mn or p_amount_kobo > mx then
    raise exception 'Top-ups must be between ₦% and ₦%', to_char(mn / 100.0, 'FM999,999,990'), to_char(mx / 100.0, 'FM999,999,990');
  end if;
  if p_payment_method_id is not null and not exists (select 1 from public.payment_methods where id = p_payment_method_id and user_id = uid) then
    raise exception 'Payment method not found';
  end if;
  insert into public.wallet_topups (user_id, amount_kobo, provider, reference, payment_method_id)
  values (uid, p_amount_kobo, case when mode = 'paystack' then 'paystack' else 'simulated' end,
          'WAKATOP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)), p_payment_method_id)
  returning * into t;
  return to_jsonb(t) - 'provider_response';
end $$;

-- Idempotent settlement of a top-up. Trusted server code only.
create or replace function public.finalize_wallet_topup(p_reference text, p_success boolean, p_amount_kobo bigint default null,
  p_payload jsonb default null, p_failure_reason text default null, p_channel text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.wallet_topups;
  bal bigint;
begin
  select * into t from public.wallet_topups where reference = p_reference for update;
  if t.id is null then raise exception 'Unknown top-up reference'; end if;
  if t.status = 'success' then return jsonb_build_object('status', 'success', 'already_processed', true, 'topup_id', t.id); end if;
  if not p_success then
    update public.wallet_topups set status = 'failed', failure_reason = coalesce(p_failure_reason, 'Declined'), provider_response = p_payload where id = t.id;
    perform public.notify_user(t.user_id, 'wallet_topup_failed', 'Wallet funding unsuccessful',
      'Your top-up of ₦' || to_char(t.amount_kobo / 100.0, 'FM999,999,990.00') || ' did not go through.', jsonb_build_object('topup_id', t.id));
    return jsonb_build_object('status', 'failed', 'topup_id', t.id);
  end if;
  if p_amount_kobo is not null and p_amount_kobo <> t.amount_kobo then
    update public.wallet_topups set status = 'failed', failure_reason = 'Amount mismatch: received ' || p_amount_kobo, provider_response = p_payload where id = t.id;
    perform public.notify_admins('payment_failed', 'Top-up amount mismatch', 'Top-up ' || t.reference || ' reported ' || p_amount_kobo || ' kobo, expected ' || t.amount_kobo, jsonb_build_object('topup_id', t.id));
    return jsonb_build_object('status', 'failed', 'reason', 'amount_mismatch');
  end if;
  update public.wallet_topups set status = 'success', paid_at = now(), provider_response = p_payload, channel = coalesce(p_channel, channel), failure_reason = null where id = t.id;
  bal := public.wallet_post(t.user_id, 'topup', t.amount_kobo, t.reference, 'Wallet funded via ' || case when t.provider = 'paystack' then 'Paystack' else 'demo checkout' end, p_topup => t.id);
  insert into public.transactions (user_id, type, direction, amount_kobo, description)
  values (t.user_id, 'wallet_topup', 'credit', t.amount_kobo, 'Wallet top-up ' || t.reference);
  perform public.notify_user(t.user_id, 'wallet_topup', 'Wallet funded',
    '₦' || to_char(t.amount_kobo / 100.0, 'FM999,999,990.00') || ' added. New balance ₦' || to_char(bal / 100.0, 'FM999,999,990.00') || '.', jsonb_build_object('topup_id', t.id));
  return jsonb_build_object('status', 'success', 'topup_id', t.id, 'balance_kobo', bal);
end $$;

-- Demo only: complete a simulated top-up. Refused in Paystack mode.
create or replace function public.simulate_wallet_topup(p_topup_id uuid, p_succeed boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.wallet_topups;
begin
  select * into t from public.wallet_topups where id = p_topup_id;
  if t.id is null or t.user_id <> uid then raise exception 'Top-up not found'; end if;
  if coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated') <> 'simulated' or t.provider <> 'simulated' then
    raise exception 'Simulated payments are disabled. Use Paystack checkout.' using errcode = '42501';
  end if;
  if t.status <> 'pending' then raise exception 'This top-up is already %', t.status; end if;
  return public.finalize_wallet_topup(t.reference, p_succeed, t.amount_kobo, jsonb_build_object('simulated', true),
    case when p_succeed then null else 'Simulated decline' end, 'simulated');
end $$;

-- ---------------------------------------------------------------------------
-- Paying for rides from the wallet
-- ---------------------------------------------------------------------------
create or replace function public.pay_trip_with_wallet(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
  pay public.payments;
  res jsonb;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or t.passenger_id <> uid then raise exception 'Trip not found'; end if;
  select * into pay from public.payments where trip_id = t.id and status in ('pending', 'success') order by created_at desc limit 1 for update;
  if pay.id is not null and pay.status = 'success' then raise exception 'This trip is already paid'; end if;
  if pay.id is null then
    -- previous attempt failed: open a fresh attempt for the same amount
    insert into public.payments (trip_id, passenger_id, purpose, amount_kobo, provider, reference)
    select t.id, t.passenger_id, x.purpose, x.amount_kobo, 'wallet', 'WAKA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16))
    from public.payments x where x.trip_id = t.id order by x.created_at desc limit 1
    returning * into pay;
    if pay.id is null then raise exception 'Nothing to pay for this trip'; end if;
  else
    update public.payments set provider = 'wallet', payment_method_id = null where id = pay.id returning * into pay;
  end if;
  -- Debit first (raises on insufficient funds), then settle: same transaction, all or nothing.
  perform public.wallet_post(uid, case when pay.purpose = 'cancellation_fee' then 'cancellation_fee_payment' else 'ride_payment' end::public.wallet_entry_type,
    -pay.amount_kobo, pay.reference, case when pay.purpose = 'cancellation_fee' then 'Cancellation fee' else 'Ride to ' || t.dropoff_address end, t.id, pay.id);
  res := public.finalize_payment(pay.reference, true, pay.amount_kobo, jsonb_build_object('wallet', true), null, 'wallet');
  return res || jsonb_build_object('balance_kobo', (select balance_kobo from public.wallets where user_id = uid), 'reference', pay.reference);
end $$;

-- ---------------------------------------------------------------------------
-- Payout accounts and withdrawals
-- ---------------------------------------------------------------------------
create or replace function public.save_payout_account(p_bank_code text, p_bank_name text, p_account_number text, p_account_name text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if p_account_number !~ '^[0-9]{10}$' then raise exception 'Account numbers have 10 digits'; end if;
  if coalesce(trim(p_account_name), '') = '' or coalesce(trim(p_bank_code), '') = '' then raise exception 'Choose a bank and confirm the account name'; end if;
  insert into public.payout_accounts (user_id, bank_code, bank_name, account_number, account_name, recipient_code, verified)
  values (uid, trim(p_bank_code), trim(p_bank_name), p_account_number, trim(p_account_name), null, false)
  on conflict (user_id) do update set bank_code = excluded.bank_code, bank_name = excluded.bank_name, account_number = excluded.account_number,
    account_name = excluded.account_name, recipient_code = null, verified = false;
  return (select to_jsonb(a) - 'recipient_code' from public.payout_accounts a where a.user_id = uid);
end $$;

-- Service only: store the verified name and Paystack recipient after resolution.
create or replace function public.set_payout_recipient(p_user uuid, p_account_name text, p_recipient_code text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.payout_accounts set account_name = coalesce(p_account_name, account_name), recipient_code = p_recipient_code, verified = true
  where user_id = p_user;
$$;

drop function if exists public.request_withdrawal(bigint, text, text, text);
create or replace function public.request_withdrawal(p_amount_kobo bigint, p_bank_name text default null, p_account_number text default null, p_account_name text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  acct public.payout_accounts;
  bal bigint;
  mn bigint := coalesce((public.get_setting('wallet') ->> 'min_withdrawal_kobo')::bigint, 100000);
  mode text := coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated');
  auto_on boolean := coalesce((public.get_setting('payouts') ->> 'auto_enabled')::boolean, false);
  auto_limit bigint := coalesce((public.get_setting('payouts') ->> 'auto_limit_kobo')::bigint, 0);
  w public.withdrawal_requests;
  is_auto boolean;
begin
  if not exists (select 1 from public.driver_profiles where user_id = uid and status in ('approved', 'suspended')) then
    raise exception 'Only registered drivers can withdraw';
  end if;
  perform public.check_rate_limit('request_withdrawal', 10, 3600);
  if p_amount_kobo < mn then raise exception 'The minimum withdrawal is ₦%', to_char(mn / 100.0, 'FM999,999,990'); end if;
  select balance_kobo into bal from public.wallets where user_id = uid for update;
  if p_amount_kobo > coalesce(bal, 0) then
    raise exception 'Insufficient balance. Available: ₦%', to_char(coalesce(bal, 0) / 100.0, 'FM999,999,990.00');
  end if;

  select * into acct from public.payout_accounts where user_id = uid;
  if p_account_number is not null then
    acct.bank_name := trim(p_bank_name); acct.account_number := trim(p_account_number); acct.account_name := trim(p_account_name);
    acct.bank_code := coalesce(acct.bank_code, null);
  elsif acct.user_id is null then
    raise exception 'Add a payout bank account first';
  end if;

  is_auto := auto_on and p_amount_kobo <= auto_limit;
  insert into public.withdrawal_requests (driver_id, amount_kobo, bank_name, bank_code, account_number, account_name, provider, transfer_reference)
  values (uid, p_amount_kobo, acct.bank_name, acct.bank_code, acct.account_number, acct.account_name,
          case when mode = 'paystack' then 'paystack' when is_auto then 'simulated' else 'manual' end,
          'WAKAPAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)))
  returning * into w;
  -- Funds leave the wallet immediately (held); a rejection or failed transfer reverses this.
  perform public.wallet_post(uid, 'withdrawal', -p_amount_kobo, 'WD-' || w.id, 'Withdrawal to ' || acct.bank_name || ' ••' || right(acct.account_number, 4), p_withdrawal => w.id);

  if is_auto and mode = 'simulated' then
    update public.withdrawal_requests set status = 'paid', payout_reference = 'SIMTRF-' || upper(substr(md5(w.id::text), 1, 10)),
      processed_at = now(), admin_note = 'Automatic payout (simulated)' where id = w.id returning * into w;
    insert into public.transactions (user_id, withdrawal_id, type, direction, amount_kobo, description)
    values (uid, w.id, 'withdrawal', 'debit', w.amount_kobo, 'Automatic payout to ' || w.bank_name || ' ••' || right(w.account_number, 4));
    perform public.notify_user(uid, 'withdrawal_status', 'Withdrawal paid', '₦' || to_char(w.amount_kobo / 100.0, 'FM999,999,990.00') || ' sent to ' || w.bank_name || ' (demo payout).', jsonb_build_object('withdrawal_id', w.id));
  else
    perform public.notify_admins('withdrawal_request', 'New withdrawal request',
      (select full_name from public.profiles where id = uid) || ' requested ₦' || to_char(p_amount_kobo / 100.0, 'FM999,999,990.00') || case when is_auto then ' (auto payout)' else '' end,
      jsonb_build_object('withdrawal_id', w.id));
  end if;
  return jsonb_build_object('id', w.id, 'status', w.status, 'auto_payout', is_auto and mode = 'paystack', 'reference', w.transfer_reference);
end $$;

-- Who may trigger a Paystack transfer for a withdrawal: finance/admin, or the
-- driver themselves when automatic payouts cover the amount. Returns what the
-- payout function needs. Granted to clients; it only ever reveals the caller's own data.
create or replace function public.authorize_payout(p_withdrawal_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  w public.withdrawal_requests;
  acct public.payout_accounts;
  is_admin boolean := public.has_admin_role(array['finance', 'admin']::public.admin_role[], uid);
  auto_on boolean := coalesce((public.get_setting('payouts') ->> 'auto_enabled')::boolean, false);
  auto_limit bigint := coalesce((public.get_setting('payouts') ->> 'auto_limit_kobo')::bigint, 0);
begin
  select * into w from public.withdrawal_requests where id = p_withdrawal_id for update;
  if w.id is null then raise exception 'Withdrawal not found'; end if;
  if not is_admin and not (w.driver_id = uid and auto_on and w.amount_kobo <= auto_limit) then
    raise exception 'This payout needs approval by WAKA finance' using errcode = '42501';
  end if;
  if w.status not in ('pending', 'approved') then raise exception 'Withdrawal is already %', w.status; end if;
  if coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated') <> 'paystack' then
    raise exception 'Automatic Paystack payouts need payments mode = paystack';
  end if;
  select * into acct from public.payout_accounts where user_id = w.driver_id;
  update public.withdrawal_requests set status = 'approved', processed_by = case when is_admin then uid else processed_by end where id = w.id;
  return jsonb_build_object('withdrawal_id', w.id, 'amount_kobo', w.amount_kobo, 'reference', w.transfer_reference,
    'bank_code', coalesce(w.bank_code, acct.bank_code), 'account_number', w.account_number, 'account_name', w.account_name,
    'recipient_code', case when acct.account_number = w.account_number then acct.recipient_code end, 'driver_id', w.driver_id);
end $$;

-- Service only: transfer initiated with Paystack.
create or replace function public.withdrawal_mark_processing(p_withdrawal_id uuid, p_transfer_code text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.withdrawal_requests set status = 'processing', transfer_code = p_transfer_code, provider = 'paystack'
  where id = p_withdrawal_id and status in ('pending', 'approved');
end $$;

-- Service only: idempotent completion from webhook (transfer.success / failed / reversed).
create or replace function public.complete_withdrawal_transfer(p_reference text, p_success boolean, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.withdrawal_requests;
begin
  select * into w from public.withdrawal_requests where transfer_reference = p_reference for update;
  if w.id is null then raise exception 'Unknown transfer reference'; end if;
  if w.status in ('paid', 'failed', 'rejected') then return jsonb_build_object('status', w.status, 'already_processed', true); end if;
  if p_success then
    update public.withdrawal_requests set status = 'paid', payout_reference = coalesce(w.transfer_code, p_reference), processed_at = now() where id = w.id;
    insert into public.transactions (user_id, withdrawal_id, type, direction, amount_kobo, description)
    values (w.driver_id, w.id, 'withdrawal', 'debit', w.amount_kobo, 'Paystack payout to ' || w.bank_name || ' ••' || right(w.account_number, 4));
    perform public.notify_user(w.driver_id, 'withdrawal_status', 'Withdrawal paid', '₦' || to_char(w.amount_kobo / 100.0, 'FM999,999,990.00') || ' has been sent to your bank account.', jsonb_build_object('withdrawal_id', w.id));
    return jsonb_build_object('status', 'paid');
  end if;
  update public.withdrawal_requests set status = 'failed', failure_reason = coalesce(p_reason, 'Transfer failed'), processed_at = now() where id = w.id;
  perform public.wallet_post(w.driver_id, 'withdrawal_reversal', w.amount_kobo, 'WD-' || w.id, 'Payout failed — funds returned to wallet', p_withdrawal => w.id);
  perform public.notify_user(w.driver_id, 'withdrawal_status', 'Withdrawal failed', 'Your payout could not be completed (' || coalesce(p_reason, 'transfer failed') || '). The money is back in your wallet.', jsonb_build_object('withdrawal_id', w.id));
  perform public.notify_admins('payout_failed', 'Payout failed', 'Transfer ' || p_reference || ' failed: ' || coalesce(p_reason, 'unknown'), jsonb_build_object('withdrawal_id', w.id));
  return jsonb_build_object('status', 'failed');
end $$;

-- Rewritten: rejection now returns the held funds to the wallet.
create or replace function public.admin_process_withdrawal(p_id uuid, p_action text, p_note text default null, p_reference text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['finance', 'admin']::public.admin_role[]);
  w public.withdrawal_requests;
  new_status public.withdrawal_status;
begin
  select * into w from public.withdrawal_requests where id = p_id for update;
  if w.id is null then raise exception 'Withdrawal not found'; end if;
  if p_action = 'approve' and w.status = 'pending' then new_status := 'approved';
  elsif p_action = 'reject' and w.status in ('pending', 'approved') then
    if coalesce(trim(p_note), '') = '' then raise exception 'A note is required to reject'; end if;
    new_status := 'rejected';
  elsif p_action = 'mark_paid' and w.status in ('pending', 'approved', 'processing') then
    if coalesce(trim(p_reference), '') = '' then raise exception 'Enter the bank transfer / payout reference'; end if;
    new_status := 'paid';
  else
    raise exception 'Cannot % a % withdrawal', p_action, w.status;
  end if;
  update public.withdrawal_requests set status = new_status, admin_note = coalesce(p_note, admin_note),
    payout_reference = coalesce(p_reference, payout_reference), processed_by = uid, processed_at = now() where id = w.id;
  if new_status = 'paid' then
    insert into public.transactions (user_id, withdrawal_id, type, direction, amount_kobo, description)
    values (w.driver_id, w.id, 'withdrawal', 'debit', w.amount_kobo, 'Payout to ' || w.bank_name || ' ••' || right(w.account_number, 4));
  elsif new_status = 'rejected' then
    perform public.wallet_post(w.driver_id, 'withdrawal_reversal', w.amount_kobo, 'WD-' || w.id, 'Withdrawal rejected — funds returned', p_withdrawal => w.id);
  end if;
  perform public.notify_user(w.driver_id, 'withdrawal_status', 'Withdrawal ' || new_status::text,
    'Your withdrawal of ₦' || to_char(w.amount_kobo / 100.0, 'FM999,999,990.00') || ' is ' || new_status::text
      || case when new_status = 'rejected' then ' and the money is back in your wallet' else '' end || coalesce('. ' || p_note, '.'),
    jsonb_build_object('withdrawal_id', w.id));
  perform public.log_audit('withdrawal.' || p_action, 'withdrawal_request', w.id::text,
    jsonb_build_object('status', w.status), jsonb_build_object('status', new_status, 'note', p_note, 'reference', p_reference));
end $$;

-- Wallet balance is now the source of truth for what a driver can withdraw.
create or replace function public.driver_wallet(uid uuid default auth.uid())
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if uid <> auth.uid() and not public.is_admin() then raise exception 'Not authorised'; end if;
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
    'available_kobo', coalesce((select balance_kobo from public.wallets where user_id = uid), 0),
    'pending_payout_kobo', (select coalesce(sum(amount_kobo), 0) from public.withdrawal_requests where driver_id = uid and status in ('pending', 'approved', 'processing')),
    'paid_out_kobo', (select coalesce(sum(amount_kobo), 0) from public.withdrawal_requests where driver_id = uid and status = 'paid'),
    'daily', (select coalesce(jsonb_agg(x order by x.day), '[]') from (
                select (date_trunc('day', e.created_at at time zone 'Africa/Lagos'))::date as day, sum(e.net_kobo) as net, count(*) as trips
                from public.driver_earnings e where e.driver_id = uid and e.created_at > now() - interval '7 days' group by 1) x)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Refunds: to the WAKA wallet (instant) or back to the original card (Paystack)
-- ---------------------------------------------------------------------------
-- Internal: records a refund and resolves the dispute. The platform funds refunds;
-- the driver's earnings are not clawed back automatically.
create or replace function public.apply_refund(p_dispute_id uuid, p_amount_kobo bigint, p_method text, p_decision text, p_provider_ref text, p_actor uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  dsp public.disputes;
  pay public.payments;
begin
  select * into dsp from public.disputes where id = p_dispute_id for update;
  if dsp.id is null then raise exception 'Dispute not found'; end if;
  select * into pay from public.payments where trip_id = dsp.trip_id and status in ('success', 'refunded') and purpose = 'trip_fare' for update;
  if pay.id is null then raise exception 'No settled payment to refund'; end if;
  if p_amount_kobo <= 0 then raise exception 'Refund amount must be positive'; end if;
  if pay.refunded_kobo + p_amount_kobo > pay.amount_kobo then raise exception 'Refund exceeds amount paid'; end if;
  update public.payments set refunded_kobo = refunded_kobo + p_amount_kobo, refund_reference = coalesce(p_provider_ref, refund_reference),
    status = case when refunded_kobo + p_amount_kobo = amount_kobo then 'refunded' else status end where id = pay.id;
  if p_method = 'wallet' then
    perform public.wallet_post(pay.passenger_id, 'refund', p_amount_kobo, 'RF-' || dsp.id || '-' || (pay.refunded_kobo + p_amount_kobo),
      'Refund: ' || left(p_decision, 100), pay.trip_id, pay.id);
  end if;
  insert into public.transactions (user_id, trip_id, payment_id, type, direction, amount_kobo, description)
  values (pay.passenger_id, pay.trip_id, pay.id, 'refund', 'credit', p_amount_kobo,
          'Refund to ' || case when p_method = 'wallet' then 'WAKA wallet' else 'original payment method' end || ': ' || left(p_decision, 100));
  update public.disputes set status = 'resolved', decision = p_decision, refund_kobo = refund_kobo + p_amount_kobo, decided_by = p_actor, decided_at = now() where id = dsp.id;
  if dsp.ticket_id is not null then update public.support_tickets set status = 'resolved', resolution = p_decision where id = dsp.ticket_id; end if;
  perform public.notify_user(dsp.raised_by, 'dispute_update', 'Refund issued',
    '₦' || to_char(p_amount_kobo / 100.0, 'FM999,999,990.00') || ' refunded to your ' || case when p_method = 'wallet' then 'WAKA wallet' else 'card/bank (may take 3–10 business days)' end || '. ' || p_decision,
    jsonb_build_object('dispute_id', dsp.id));
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (p_actor, 'dispute.refund', 'dispute', dsp.id::text, jsonb_build_object('status', dsp.status),
          jsonb_build_object('status', 'resolved', 'refund_kobo', p_amount_kobo, 'method', p_method, 'provider_ref', p_provider_ref, 'decision', p_decision));
end $$;

drop function if exists public.admin_decide_dispute(uuid, public.dispute_status, text, bigint);
create or replace function public.admin_decide_dispute(p_id uuid, p_status public.dispute_status, p_decision text, p_refund_kobo bigint default 0, p_refund_method text default 'wallet')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['support', 'admin', 'finance']::public.admin_role[]);
  dsp public.disputes;
begin
  select * into dsp from public.disputes where id = p_id for update;
  if dsp.id is null then raise exception 'Dispute not found'; end if;
  if coalesce(trim(p_decision), '') = '' then raise exception 'Record the decision'; end if;
  if coalesce(p_refund_kobo, 0) > 0 then
    if p_status <> 'resolved' then raise exception 'Refunds can only be issued when resolving'; end if;
    if p_refund_method <> 'wallet' then raise exception 'Card refunds are issued through Paystack (use “Refund to card”)'; end if;
    perform public.apply_refund(p_id, p_refund_kobo, 'wallet', p_decision, null, uid);
    return;
  end if;
  update public.disputes set status = p_status, decision = p_decision, decided_by = uid, decided_at = now() where id = p_id;
  if dsp.ticket_id is not null and p_status in ('resolved', 'rejected') then
    update public.support_tickets set status = 'resolved', resolution = p_decision where id = dsp.ticket_id;
  end if;
  perform public.notify_user(dsp.raised_by, 'dispute_update', 'Dispute ' || replace(p_status::text, '_', ' '), p_decision, jsonb_build_object('dispute_id', p_id));
  perform public.log_audit('dispute.' || p_status, 'dispute', p_id::text, jsonb_build_object('status', dsp.status), jsonb_build_object('status', p_status, 'decision', p_decision));
end $$;

-- Client-callable pre-check for a card refund; the edge function then calls Paystack.
create or replace function public.authorize_card_refund(p_dispute_id uuid, p_amount_kobo bigint)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['finance', 'admin']::public.admin_role[]);
  dsp public.disputes;
  pay public.payments;
begin
  select * into dsp from public.disputes where id = p_dispute_id;
  if dsp.id is null or dsp.status not in ('open', 'under_review') then raise exception 'Dispute is not open'; end if;
  select * into pay from public.payments where trip_id = dsp.trip_id and status in ('success', 'refunded') and purpose = 'trip_fare';
  if pay.id is null then raise exception 'No settled payment to refund'; end if;
  if pay.provider <> 'paystack' then raise exception 'This trip was paid by % — refund it to the WAKA wallet instead', pay.provider; end if;
  if p_amount_kobo <= 0 or pay.refunded_kobo + p_amount_kobo > pay.amount_kobo then raise exception 'Invalid refund amount'; end if;
  return jsonb_build_object('reference', pay.reference, 'payment_id', pay.id, 'admin_id', uid);
end $$;

-- Service only: record a Paystack refund after the API accepted it.
create or replace function public.record_card_refund(p_dispute_id uuid, p_amount_kobo bigint, p_decision text, p_provider_ref text, p_admin uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  select public.apply_refund(p_dispute_id, p_amount_kobo, 'original', p_decision, p_provider_ref, p_admin);
$$;

create or replace function public.admin_adjust_wallet(p_user_id uuid, p_amount_kobo bigint, p_reason text)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['finance', 'admin']::public.admin_role[]);
  bal bigint;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  bal := public.wallet_post(p_user_id, 'adjustment', p_amount_kobo, 'ADJ-' || gen_random_uuid(), 'Adjustment by WAKA: ' || p_reason);
  insert into public.transactions (user_id, type, direction, amount_kobo, description)
  values (p_user_id, 'adjustment', case when p_amount_kobo > 0 then 'credit' else 'debit' end, abs(p_amount_kobo), 'Wallet adjustment: ' || p_reason);
  perform public.notify_user(p_user_id, 'wallet_adjustment', 'Wallet adjusted', case when p_amount_kobo > 0 then '+' else '−' end || '₦' || to_char(abs(p_amount_kobo) / 100.0, 'FM999,999,990.00') || ': ' || p_reason);
  perform public.log_audit('wallet.adjust', 'wallet', p_user_id::text, null, jsonb_build_object('amount_kobo', p_amount_kobo, 'reason', p_reason, 'balance_after', bal));
  return bal;
end $$;

-- ---------------------------------------------------------------------------
-- Context, stats, views, security
-- ---------------------------------------------------------------------------
create or replace function public.admin_wallet_stats()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_admin(array['admin', 'support', 'finance']::public.admin_role[]);
begin
  return jsonb_build_object(
    'total_wallet_balance_kobo', (select coalesce(sum(balance_kobo), 0) from public.wallets),
    'driver_wallet_balance_kobo', (select coalesce(sum(w.balance_kobo), 0) from public.wallets w join public.driver_profiles d on d.user_id = w.user_id),
    'topups_kobo', (select coalesce(sum(amount_kobo), 0) from public.wallet_topups where status = 'success'),
    'topups_count', (select count(*) from public.wallet_topups where status = 'success'),
    'wallet_ride_payments_kobo', (select coalesce(sum(amount_kobo), 0) from public.payments where provider = 'wallet' and status in ('success', 'refunded')),
    'processing_payouts', (select count(*) from public.withdrawal_requests where status = 'processing'),
    'failed_payouts', (select count(*) from public.withdrawal_requests where status = 'failed'));
end $$;

create view public.v_wallets with (security_invoker = on) as
select w.*, p.full_name, p.email, p.phone, p.account_status,
  exists (select 1 from public.driver_profiles d where d.user_id = w.user_id and d.status in ('approved', 'suspended')) as is_driver,
  (select max(e.created_at) from public.wallet_entries e where e.user_id = w.user_id) as last_activity_at
from public.wallets w join public.profiles p on p.id = w.user_id;

create view public.v_wallet_entries with (security_invoker = on) as
select e.*, p.full_name as user_name from public.wallet_entries e join public.profiles p on p.id = e.user_id;

alter table public.wallets enable row level security;
alter table public.wallet_entries enable row level security;
alter table public.wallet_topups enable row level security;
alter table public.payout_accounts enable row level security;
create policy wallets_read on public.wallets for select using (user_id = auth.uid() or public.is_admin());
create policy wallet_entries_read on public.wallet_entries for select using (user_id = auth.uid() or public.is_admin());
create policy wallet_topups_read on public.wallet_topups for select using (user_id = auth.uid() or public.is_admin());
create policy payout_accounts_read on public.payout_accounts for select using (user_id = auth.uid() or public.is_admin());

revoke all on public.wallets, public.wallet_entries, public.wallet_topups, public.payout_accounts, public.v_wallets, public.v_wallet_entries from anon;
revoke insert, update, delete, truncate on public.wallets, public.wallet_entries, public.wallet_topups, public.payout_accounts from authenticated;
grant select on public.wallets, public.wallet_entries, public.wallet_topups, public.payout_accounts, public.v_wallets, public.v_wallet_entries to authenticated;
grant all on public.wallets, public.wallet_entries, public.wallet_topups, public.payout_accounts to service_role;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.get_my_wallet(), public.create_wallet_topup(bigint, uuid), public.simulate_wallet_topup(uuid, boolean),
  public.pay_trip_with_wallet(uuid), public.save_payout_account(text, text, text, text),
  public.request_withdrawal(bigint, text, text, text), public.authorize_payout(uuid),
  public.admin_process_withdrawal(uuid, text, text, text), public.driver_wallet(uuid),
  public.admin_decide_dispute(uuid, public.dispute_status, text, bigint, text), public.authorize_card_refund(uuid, bigint),
  public.admin_adjust_wallet(uuid, bigint, text), public.admin_wallet_stats()
to authenticated;
-- wallet_post, finalize_wallet_topup, set_payout_recipient, withdrawal_mark_processing,
-- complete_withdrawal_transfer, apply_refund, record_card_refund: service_role only.
revoke execute on function public.wallet_post(uuid, public.wallet_entry_type, bigint, text, text, uuid, uuid, uuid, uuid),
  public.finalize_wallet_topup(text, boolean, bigint, jsonb, text, text), public.set_payout_recipient(uuid, text, text),
  public.withdrawal_mark_processing(uuid, text), public.complete_withdrawal_transfer(text, boolean, text),
  public.apply_refund(uuid, bigint, text, text, text, uuid), public.record_card_refund(uuid, bigint, text, text, uuid) from authenticated;
grant execute on all functions in schema public to service_role;

do $rt$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.wallets, public.withdrawal_requests;
  end if;
end $rt$;
alter table public.fare_configurations alter column commission_bps set default 1000;
