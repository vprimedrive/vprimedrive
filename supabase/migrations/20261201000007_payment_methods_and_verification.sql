-- Card tokenisation helpers and phone verification sync.

-- Demo only: add a fake saved card (no token) so the payment-method UI can be
-- exercised without Paystack. Refused unless simulation is enabled.
create or replace function public.dev_add_demo_card()
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_simulation();
  pm uuid;
  n int;
begin
  select count(*) into n from public.payment_methods where user_id = uid;
  if n >= 5 then raise exception 'You can save up to 5 cards'; end if;
  insert into public.payment_methods (user_id, provider, brand, last4, exp_month, exp_year, bank, signature, is_default)
  values (uid, 'paystack', (array['visa', 'mastercard', 'verve'])[1 + (n % 3)], lpad((4081 + n * 1111)::text, 4, '0'), '12', '2030',
          'Demo Bank', 'SIG_DEMO_' || replace(gen_random_uuid()::text, '-', ''), n = 0)
  returning id into pm;
  return pm;
end $$;

-- After a successful Supabase phone OTP, copy the verified number to the profile.
create or replace function public.sync_phone_verification()
returns boolean language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  verified_phone text;
begin
  execute 'select phone from auth.users where id = $1 and phone_confirmed_at is not null' into verified_phone using uid;
  if verified_phone is null then return false; end if;
  update public.profiles set phone = '+' || ltrim(verified_phone, '+'), phone_verified = true where id = uid;
  return true;
end $$;

revoke execute on function public.dev_add_demo_card(), public.sync_phone_verification() from public, anon;
grant execute on function public.dev_add_demo_card(), public.sync_phone_verification() to authenticated;
