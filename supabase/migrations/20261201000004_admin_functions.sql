-- VPrime Drive — administrator RPCs. Every one checks the admin role and
-- writes to audit_logs.

create or replace function public.admin_review_driver(p_driver_id uuid, p_action text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['admin', 'support']::public.admin_role[]);
  d public.driver_profiles;
  new_status public.driver_status;
begin
  select * into d from public.driver_profiles where user_id = p_driver_id for update;
  if d.user_id is null then raise exception 'Driver not found'; end if;

  if p_action = 'approve' then
    if d.status not in ('pending_review', 'rejected') then raise exception 'Only pending or rejected applications can be approved'; end if;
    if d.license_expiry is not null and d.license_expiry < current_date then raise exception 'Driving licence has expired'; end if;
    new_status := 'approved';
    update public.driver_documents set status = 'approved', reviewed_by = uid, reviewed_at = now()
      where driver_id = p_driver_id and status = 'pending';
    insert into public.user_roles (user_id, role) values (p_driver_id, 'driver') on conflict do nothing;
  elsif p_action = 'reject' then
    if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required to reject an application'; end if;
    if d.status not in ('pending_review', 'approved') then raise exception 'Only pending applications can be rejected'; end if;
    new_status := 'rejected';
  elsif p_action = 'suspend' then
    if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required to suspend a driver'; end if;
    if exists (select 1 from public.trips where driver_id = p_driver_id and status = 'in_progress') then
      raise exception 'Driver has a trip in progress; suspend after it ends';
    end if;
    new_status := 'suspended';
  elsif p_action = 'reactivate' then
    if d.status <> 'suspended' then raise exception 'Driver is not suspended'; end if;
    new_status := 'approved';
  else
    raise exception 'Unknown action %', p_action;
  end if;

  update public.driver_profiles set
    status = new_status,
    rejection_reason = case when new_status in ('rejected', 'suspended') then p_reason else null end,
    approved_at = case when new_status = 'approved' then coalesce(approved_at, now()) else approved_at end,
    reviewed_by = uid,
    is_online = case when new_status = 'approved' then is_online else false end
  where user_id = p_driver_id;
  if new_status <> 'approved' then
    update public.ride_offers set status = 'cancelled', responded_at = now() where driver_id = p_driver_id and status = 'pending';
    update public.profiles set active_mode = 'passenger' where id = p_driver_id;
  end if;

  perform public.notify_user(p_driver_id, 'driver_verification',
    case new_status when 'approved' then 'You are approved to drive!' when 'rejected' then 'Application not approved'
                    when 'suspended' then 'Driver account suspended' else 'Account update' end,
    case new_status when 'approved' then 'Switch to Driver Mode and go online to start earning.'
                    else coalesce(p_reason, 'Contact support for details.') end,
    jsonb_build_object('status', new_status));
  perform public.log_audit('driver.' || p_action, 'driver_profile', p_driver_id::text,
    jsonb_build_object('status', d.status), jsonb_build_object('status', new_status, 'reason', p_reason));
  return jsonb_build_object('status', new_status);
end $$;

create or replace function public.admin_review_document(p_document_id uuid, p_status public.document_status, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['admin', 'support']::public.admin_role[]);
  doc public.driver_documents;
begin
  select * into doc from public.driver_documents where id = p_document_id for update;
  if doc.id is null then raise exception 'Document not found'; end if;
  update public.driver_documents set status = p_status, review_note = p_note, reviewed_by = uid, reviewed_at = now() where id = doc.id;
  perform public.log_audit('document.' || p_status, 'driver_document', doc.id::text,
    jsonb_build_object('status', doc.status), jsonb_build_object('status', p_status, 'note', p_note));
end $$;

create or replace function public.admin_set_account_status(p_user_id uuid, p_status public.account_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['admin', 'support']::public.admin_role[]);
  before_status public.account_status;
begin
  if p_user_id = uid then raise exception 'You cannot change your own account status'; end if;
  if p_status = 'suspended' and coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  if public.is_admin(p_user_id) and not public.has_admin_role(array['super_admin']::public.admin_role[], uid) then
    raise exception 'Only a super admin can suspend another administrator';
  end if;
  select account_status into before_status from public.profiles where id = p_user_id for update;
  update public.profiles set account_status = p_status, suspension_reason = case when p_status = 'suspended' then p_reason end where id = p_user_id;
  if p_status = 'suspended' then
    update public.driver_profiles set is_online = false where user_id = p_user_id;
    update public.ride_requests set status = 'cancelled', cancel_reason = 'Account suspended' where passenger_id = p_user_id and status = 'searching';
  end if;
  perform public.notify_user(p_user_id, 'account_status', case when p_status = 'suspended' then 'Account suspended' else 'Account reactivated' end,
    coalesce(p_reason, 'Your account is active again.'));
  perform public.log_audit('account.' || p_status, 'profile', p_user_id::text,
    jsonb_build_object('account_status', before_status), jsonb_build_object('account_status', p_status, 'reason', p_reason));
end $$;

-- Publish a new pricing version. Active trips keep their fare snapshot;
-- requests already in flight keep the configuration they were quoted.
create or replace function public.admin_publish_fare_configuration(p jsonb, p_service_area_id uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['admin']::public.admin_role[]);
  prev public.fare_configurations;
  new_id uuid;
  next_version integer;
begin
  select * into prev from public.fare_configurations
   where is_active and service_area_id is not distinct from p_service_area_id for update;
  select coalesce(max(version), 0) + 1 into next_version from public.fare_configurations
   where service_area_id is not distinct from p_service_area_id;
  update public.fare_configurations set is_active = false where id = prev.id;

  insert into public.fare_configurations (
    service_area_id, version, is_active, base_fare_kobo, rate_per_minute_kobo, minimum_fare_kobo, booking_fee_kobo,
    commission_bps, waiting_rate_per_minute_kobo, free_waiting_seconds, stationary_grace_seconds,
    movement_speed_threshold_mps, max_gps_accuracy_m, max_plausible_speed_mps, max_gps_gap_seconds,
    cancellation_fee_kobo, search_radius_km, offer_timeout_seconds, offer_batch_size, notes, created_by)
  values (
    p_service_area_id, next_version, true,
    coalesce((p ->> 'base_fare_kobo')::bigint, prev.base_fare_kobo, 0),
    coalesce((p ->> 'rate_per_minute_kobo')::bigint, prev.rate_per_minute_kobo, 30000),
    coalesce((p ->> 'minimum_fare_kobo')::bigint, prev.minimum_fare_kobo, 0),
    coalesce((p ->> 'booking_fee_kobo')::bigint, prev.booking_fee_kobo, 0),
    coalesce((p ->> 'commission_bps')::int, prev.commission_bps, 2000),
    coalesce((p ->> 'waiting_rate_per_minute_kobo')::bigint, prev.waiting_rate_per_minute_kobo, 0),
    coalesce((p ->> 'free_waiting_seconds')::int, prev.free_waiting_seconds, 300),
    coalesce((p ->> 'stationary_grace_seconds')::int, prev.stationary_grace_seconds, 90),
    coalesce((p ->> 'movement_speed_threshold_mps')::numeric, prev.movement_speed_threshold_mps, 1.4),
    coalesce((p ->> 'max_gps_accuracy_m')::numeric, prev.max_gps_accuracy_m, 50),
    coalesce((p ->> 'max_plausible_speed_mps')::numeric, prev.max_plausible_speed_mps, 55),
    coalesce((p ->> 'max_gps_gap_seconds')::int, prev.max_gps_gap_seconds, 60),
    coalesce((p ->> 'cancellation_fee_kobo')::bigint, prev.cancellation_fee_kobo, 0),
    coalesce((p ->> 'search_radius_km')::numeric, prev.search_radius_km, 5),
    coalesce((p ->> 'offer_timeout_seconds')::int, prev.offer_timeout_seconds, 30),
    coalesce((p ->> 'offer_batch_size')::int, prev.offer_batch_size, 1),
    p ->> 'notes', uid)
  returning id into new_id;

  perform public.log_audit('fare_configuration.publish', 'fare_configuration', new_id::text,
    to_jsonb(prev), (select to_jsonb(f) from public.fare_configurations f where f.id = new_id));
  return new_id;
end $$;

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
  elsif p_action = 'mark_paid' and w.status in ('pending', 'approved') then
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
  end if;
  perform public.notify_user(w.driver_id, 'withdrawal_status', 'Withdrawal ' || new_status::text,
    'Your withdrawal of ₦' || to_char(w.amount_kobo / 100.0, 'FM999,999,990.00') || ' is ' || new_status::text || coalesce('. ' || p_note, '.'),
    jsonb_build_object('withdrawal_id', w.id));
  perform public.log_audit('withdrawal.' || p_action, 'withdrawal_request', w.id::text,
    jsonb_build_object('status', w.status), jsonb_build_object('status', new_status, 'note', p_note, 'reference', p_reference));
end $$;

create or replace function public.admin_update_ticket(p_id uuid, p_status public.ticket_status, p_priority text default null, p_resolution text default null, p_assign_to_me boolean default false)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['support', 'admin']::public.admin_role[]);
  tk public.support_tickets;
begin
  select * into tk from public.support_tickets where id = p_id for update;
  if tk.id is null then raise exception 'Ticket not found'; end if;
  update public.support_tickets set status = p_status, priority = coalesce(p_priority, priority),
    resolution = coalesce(p_resolution, resolution), assigned_to = case when p_assign_to_me then uid else assigned_to end
  where id = p_id;
  if p_status in ('resolved', 'closed') and tk.status not in ('resolved', 'closed') then
    perform public.notify_user(tk.user_id, 'support_update', 'Support ticket ' || p_status::text, coalesce(p_resolution, tk.subject), jsonb_build_object('ticket_id', p_id));
  end if;
  perform public.log_audit('ticket.update', 'support_ticket', p_id::text, jsonb_build_object('status', tk.status),
    jsonb_build_object('status', p_status, 'resolution', p_resolution));
end $$;

-- Record a dispute decision. A refund is recorded in the ledger; the money
-- itself is returned via the payment provider (see README).
create or replace function public.admin_decide_dispute(p_id uuid, p_status public.dispute_status, p_decision text, p_refund_kobo bigint default 0)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['support', 'admin', 'finance']::public.admin_role[]);
  dsp public.disputes;
  pay public.payments;
begin
  select * into dsp from public.disputes where id = p_id for update;
  if dsp.id is null then raise exception 'Dispute not found'; end if;
  if coalesce(trim(p_decision), '') = '' then raise exception 'Record the decision'; end if;
  if coalesce(p_refund_kobo, 0) > 0 then
    if p_status <> 'resolved' then raise exception 'Refunds can only be issued when resolving'; end if;
    select * into pay from public.payments where trip_id = dsp.trip_id and status in ('success', 'refunded') and purpose = 'trip_fare' for update;
    if pay.id is null then raise exception 'No settled payment to refund'; end if;
    if pay.refunded_kobo + p_refund_kobo > pay.amount_kobo then raise exception 'Refund exceeds amount paid'; end if;
    update public.payments set refunded_kobo = refunded_kobo + p_refund_kobo,
      status = case when refunded_kobo + p_refund_kobo = amount_kobo then 'refunded' else status end where id = pay.id;
    insert into public.transactions (user_id, trip_id, payment_id, type, direction, amount_kobo, description)
    values (pay.passenger_id, pay.trip_id, pay.id, 'refund', 'credit', p_refund_kobo, 'Refund: ' || left(p_decision, 120));
  end if;
  update public.disputes set status = p_status, decision = p_decision, refund_kobo = refund_kobo + coalesce(p_refund_kobo, 0),
    decided_by = uid, decided_at = now() where id = p_id;
  if dsp.ticket_id is not null and p_status in ('resolved', 'rejected') then
    update public.support_tickets set status = 'resolved', resolution = p_decision where id = dsp.ticket_id;
  end if;
  perform public.notify_user(dsp.raised_by, 'dispute_update', 'Dispute ' || replace(p_status::text, '_', ' '), p_decision, jsonb_build_object('dispute_id', p_id));
  perform public.log_audit('dispute.' || p_status, 'dispute', p_id::text, jsonb_build_object('status', dsp.status),
    jsonb_build_object('status', p_status, 'decision', p_decision, 'refund_kobo', p_refund_kobo));
end $$;

create or replace function public.admin_review_trip_flag(p_trip_id uuid, p_note text, p_clear boolean default false)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_admin(array['support', 'admin']::public.admin_role[]);
begin
  update public.trips set flag_reviewed_at = now(), is_flagged = case when p_clear then false else is_flagged end where id = p_trip_id;
  perform public.log_trip_event(p_trip_id, 'flag_reviewed', jsonb_build_object('note', p_note, 'cleared', p_clear));
  perform public.log_audit('trip.flag_review', 'trip', p_trip_id::text, null, jsonb_build_object('note', p_note, 'cleared', p_clear));
end $$;

create or replace function public.admin_cancel_trip(p_trip_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['support', 'admin']::public.admin_role[]);
  t public.trips;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.status not in ('accepted', 'arrived', 'in_progress') then raise exception 'Only active trips can be cancelled'; end if;
  update public.trips set status = 'cancelled', cancelled_at = now(), cancelled_by = uid, cancel_reason = 'Admin: ' || p_reason where id = t.id;
  update public.ride_requests set status = 'cancelled' where id = t.ride_request_id;
  perform public.notify_user(t.passenger_id, 'ride_cancelled', 'Ride cancelled by VPrime support', p_reason, jsonb_build_object('trip_id', t.id));
  perform public.notify_user(t.driver_id, 'ride_cancelled', 'Ride cancelled by VPrime support', p_reason, jsonb_build_object('trip_id', t.id));
  perform public.log_trip_event(t.id, 'admin_cancelled', jsonb_build_object('reason', p_reason));
  perform public.log_audit('trip.cancel', 'trip', t.id::text, jsonb_build_object('status', t.status), jsonb_build_object('status', 'cancelled', 'reason', p_reason));
end $$;

create or replace function public.admin_update_setting(p_key text, p_value jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['admin']::public.admin_role[]);
  before_value jsonb;
begin
  if p_key = 'payments_mode' and p_value #>> '{}' not in ('simulated', 'paystack') then
    raise exception 'payments_mode must be simulated or paystack';
  end if;
  select value into before_value from public.app_settings where key = p_key;
  insert into public.app_settings (key, value, updated_by, updated_at) values (p_key, p_value, uid, now())
  on conflict (key) do update set value = excluded.value, updated_by = uid, updated_at = now();
  perform public.log_audit('setting.update', 'app_setting', p_key, before_value, p_value);
end $$;

create or replace function public.admin_upsert_service_area(p_id uuid, p_name text, p_city text, p_lat double precision, p_lng double precision, p_radius_km numeric, p_active boolean)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['admin']::public.admin_role[]);
  before_row jsonb;
  rid uuid;
begin
  if p_id is not null then select to_jsonb(a) into before_row from public.service_areas a where id = p_id; end if;
  insert into public.service_areas (id, name, city, center_lat, center_lng, radius_km, is_active)
  values (coalesce(p_id, gen_random_uuid()), p_name, p_city, p_lat, p_lng, p_radius_km, p_active)
  on conflict (id) do update set name = excluded.name, city = excluded.city, center_lat = excluded.center_lat,
    center_lng = excluded.center_lng, radius_km = excluded.radius_km, is_active = excluded.is_active
  returning id into rid;
  perform public.log_audit('service_area.upsert', 'service_area', rid::text, before_row, (select to_jsonb(a) from public.service_areas a where id = rid));
  return rid;
end $$;

create or replace function public.admin_set_admin_role(p_user_id uuid, p_role public.admin_role default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_admin(array['super_admin']::public.admin_role[]);
  before_role public.admin_role;
begin
  if p_user_id = uid then raise exception 'You cannot change your own admin role'; end if;
  select admin_role into before_role from public.admin_users where user_id = p_user_id;
  if p_role is null then
    delete from public.admin_users where user_id = p_user_id;
    delete from public.user_roles where user_id = p_user_id and role = 'admin';
  else
    insert into public.admin_users (user_id, admin_role, created_by) values (p_user_id, p_role, uid)
    on conflict (user_id) do update set admin_role = excluded.admin_role;
    insert into public.user_roles (user_id, role) values (p_user_id, 'admin') on conflict do nothing;
  end if;
  perform public.log_audit('admin.role', 'profile', p_user_id::text, to_jsonb(before_role), to_jsonb(p_role));
end $$;

create or replace function public.admin_find_user_by_email(p_email text)
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_admin(array['super_admin']::public.admin_role[]);
begin
  return (select id from public.profiles where lower(email) = lower(trim(p_email)));
end $$;

-- ---------------------------------------------------------------------------
-- Analytics
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard_stats()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_admin(array['admin', 'support', 'finance']::public.admin_role[]);
begin
  return jsonb_build_object(
    'total_users', (select count(*) from public.profiles),
    'total_passengers', (select count(*) from public.user_roles where role = 'passenger'),
    'total_drivers', (select count(*) from public.driver_profiles where status <> 'incomplete'),
    'approved_drivers', (select count(*) from public.driver_profiles where status = 'approved'),
    'pending_drivers', (select count(*) from public.driver_profiles where status = 'pending_review'),
    'online_drivers', (select count(*) from public.driver_profiles where is_online and status = 'approved'),
    'active_trips', (select count(*) from public.trips where status in ('accepted', 'arrived', 'in_progress')),
    'searching_requests', (select count(*) from public.ride_requests where status = 'searching'),
    'completed_trips', (select count(*) from public.trips where status = 'completed'),
    'awaiting_payment', (select count(*) from public.trips where status = 'awaiting_payment'),
    'flagged_trips', (select count(*) from public.trips where is_flagged and flag_reviewed_at is null),
    'gross_volume_kobo', (select coalesce(sum(amount_kobo), 0) from public.payments where status in ('success', 'refunded')),
    'platform_revenue_kobo', (select coalesce(sum(amount_kobo), 0) from public.platform_commissions),
    'driver_earnings_kobo', (select coalesce(sum(net_kobo), 0) from public.driver_earnings),
    'refunds_kobo', (select coalesce(sum(refunded_kobo), 0) from public.payments),
    'failed_payments', (select count(*) from public.payments where status = 'failed'),
    'pending_withdrawals', (select count(*) from public.withdrawal_requests where status in ('pending', 'approved')),
    'pending_withdrawals_kobo', (select coalesce(sum(amount_kobo), 0) from public.withdrawal_requests where status in ('pending', 'approved')),
    'paid_out_kobo', (select coalesce(sum(amount_kobo), 0) from public.withdrawal_requests where status = 'paid'),
    'open_tickets', (select count(*) from public.support_tickets where status in ('open', 'in_progress')),
    'open_disputes', (select count(*) from public.disputes where status in ('open', 'under_review'))
  );
end $$;

create or replace function public.admin_daily_series(p_days integer default 14)
returns table (day date, trips integer, completed integer, cancelled integer, revenue_kobo bigint, commission_kobo bigint,
               driver_earnings_kobo bigint, new_users integer, new_drivers integer, active_drivers integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_admin(array['admin', 'support', 'finance']::public.admin_role[]);
begin
  return query
  with days as (
    select generate_series((now() at time zone 'Africa/Lagos')::date - (least(greatest(p_days, 1), 365) - 1), (now() at time zone 'Africa/Lagos')::date, interval '1 day')::date as d
  )
  select days.d,
    (select count(*)::int from public.trips t where (t.created_at at time zone 'Africa/Lagos')::date = days.d),
    (select count(*)::int from public.trips t where t.status = 'completed' and (t.completed_at at time zone 'Africa/Lagos')::date = days.d),
    (select count(*)::int from public.trips t where t.status = 'cancelled' and (t.cancelled_at at time zone 'Africa/Lagos')::date = days.d),
    (select coalesce(sum(p.amount_kobo), 0)::bigint from public.payments p where p.status in ('success', 'refunded') and (p.paid_at at time zone 'Africa/Lagos')::date = days.d),
    (select coalesce(sum(c.amount_kobo), 0)::bigint from public.platform_commissions c where (c.created_at at time zone 'Africa/Lagos')::date = days.d),
    (select coalesce(sum(e.net_kobo), 0)::bigint from public.driver_earnings e where (e.created_at at time zone 'Africa/Lagos')::date = days.d),
    (select count(*)::int from public.profiles p where (p.created_at at time zone 'Africa/Lagos')::date = days.d),
    (select count(*)::int from public.driver_profiles d where (coalesce(d.submitted_at, d.created_at) at time zone 'Africa/Lagos')::date = days.d and d.status <> 'incomplete'),
    (select count(distinct t.driver_id)::int from public.trips t where (t.created_at at time zone 'Africa/Lagos')::date = days.d)
  from days order by days.d;
end $$;
