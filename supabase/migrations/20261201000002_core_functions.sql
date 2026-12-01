-- VPrime Drive — helpers, movement meter, fare maths, account bootstrap.

alter table public.profiles add column is_demo boolean not null default false;

-- ---------------------------------------------------------------------------
-- Identity helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admin(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.admin_users a where a.user_id = uid);
$$;

create or replace function public.has_admin_role(roles public.admin_role[], uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.admin_users a
    where a.user_id = uid and (a.admin_role = 'super_admin' or a.admin_role = any (roles))
  );
$$;

create or replace function public.assert_admin(roles public.admin_role[] default array['admin']::public.admin_role[])
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.has_admin_role(roles, uid) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  return uid;
end $$;

-- Returns the caller's id, raising if not signed in or suspended.
create or replace function public.assert_active_user()
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  st public.account_status;
begin
  if uid is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  select account_status into st from public.profiles where id = uid;
  if st is null then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if st = 'suspended' then
    raise exception 'Your account is suspended. Contact support.' using errcode = '42501';
  end if;
  return uid;
end $$;

create or replace function public.is_approved_driver(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.driver_profiles d join public.profiles p on p.id = d.user_id
    where d.user_id = uid and d.status = 'approved' and p.account_status = 'active'
  );
$$;

create or replace function public.get_setting(p_key text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select value from public.app_settings where key = p_key;
$$;

create or replace function public.simulation_enabled()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (value)::text::boolean from public.app_settings where key = 'simulation_enabled'), false);
$$;

-- ---------------------------------------------------------------------------
-- Notifications, audit, events, rate limiting
-- ---------------------------------------------------------------------------
create or replace function public.notify_user(p_user uuid, p_type text, p_title text, p_body text, p_data jsonb default '{}')
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.notifications (user_id, type, title, body, data) values (p_user, p_type, p_title, p_body, coalesce(p_data, '{}'));
$$;

create or replace function public.notify_admins(p_type text, p_title text, p_body text, p_data jsonb default '{}')
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.notifications (user_id, type, title, body, data)
  select a.user_id, p_type, p_title, p_body, coalesce(p_data, '{}') from public.admin_users a;
$$;

create or replace function public.log_audit(p_action text, p_entity_type text, p_entity_id text, p_before jsonb default null, p_after jsonb default null)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, p_before, p_after);
$$;

create or replace function public.log_trip_event(p_trip uuid, p_type text, p_data jsonb default '{}')
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.trip_events (trip_id, event_type, actor_id, data) values (p_trip, p_type, auth.uid(), coalesce(p_data, '{}'));
$$;

-- Fixed-window limiter. Raises when the caller exceeds p_max calls per window.
create or replace function public.check_rate_limit(p_action text, p_max integer, p_window_seconds integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  ws timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  c integer;
begin
  if uid is null then return; end if;
  insert into public.rate_limits (user_id, action, window_start, count) values (uid, p_action, ws, 1)
  on conflict (user_id, action, window_start) do update set count = public.rate_limits.count + 1
  returning count into c;
  if c > p_max then
    raise exception 'Too many requests. Please wait a moment and try again.' using errcode = '54000';
  end if;
  delete from public.rate_limits where window_start < now() - interval '1 day';
end $$;

-- ---------------------------------------------------------------------------
-- Geo and money
-- ---------------------------------------------------------------------------
-- Mirrors packages/core/src/geo.ts haversineM()
create or replace function public.haversine_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable parallel safe as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )));
$$;

create or replace function public.div_round_half_up(n bigint, d bigint)
returns bigint language sql immutable parallel safe as $$
  select case when n >= 0 then (n + d / 2) / d else -((-n + d / 2) / d) end;
$$;

-- (active ms / 60000) × rate, in integer kobo. Mirrors meteredFareKobo().
create or replace function public.metered_fare_kobo(p_active_ms bigint, p_rate_per_minute_kobo bigint)
returns bigint language sql immutable parallel safe as $$
  select public.div_round_half_up(p_active_ms * p_rate_per_minute_kobo, 60000);
$$;

create or replace function public.waiting_fee_kobo(p_waiting_ms bigint, p_free_seconds integer, p_rate bigint)
returns bigint language sql immutable parallel safe as $$
  select public.div_round_half_up(greatest(0, coalesce(p_waiting_ms, 0) - p_free_seconds::bigint * 1000) * p_rate, 60000);
$$;

-- Mirrors computeFareBreakdown(). Returns jsonb with every component.
create or replace function public.compute_fare_breakdown(p_active_ms bigint, p_waiting_ms bigint, s public.fare_snapshots)
returns jsonb language plpgsql immutable as $$
declare
  metered bigint := public.metered_fare_kobo(p_active_ms, s.rate_per_minute_kobo);
  waiting bigint := public.waiting_fee_kobo(p_waiting_ms, s.free_waiting_seconds, s.waiting_rate_per_minute_kobo);
  subtotal bigint;
  total bigint;
  commission bigint;
  min_applied boolean;
begin
  subtotal := s.base_fare_kobo + metered + waiting + s.booking_fee_kobo;
  min_applied := subtotal < s.minimum_fare_kobo;
  total := case when min_applied then s.minimum_fare_kobo else subtotal end;
  commission := least(total, public.div_round_half_up(greatest(0, total - s.booking_fee_kobo) * s.commission_bps, 10000) + s.booking_fee_kobo);
  return jsonb_build_object(
    'active_ms', p_active_ms,
    'waiting_ms', coalesce(p_waiting_ms, 0),
    'base_fare_kobo', s.base_fare_kobo,
    'metered_fare_kobo', metered,
    'waiting_fee_kobo', waiting,
    'booking_fee_kobo', s.booking_fee_kobo,
    'subtotal_kobo', subtotal,
    'minimum_fare_applied', min_applied,
    'total_kobo', total,
    'commission_kobo', commission,
    'driver_earning_kobo', total - commission,
    'rate_per_minute_kobo', s.rate_per_minute_kobo,
    'commission_bps', s.commission_bps
  );
end $$;

-- Active pricing for a service area, falling back to the platform default.
create or replace function public.active_fare_config(p_area uuid default null)
returns public.fare_configurations language sql stable security definer set search_path = public, pg_temp as $$
  select f.* from public.fare_configurations f
  where f.is_active and (f.service_area_id = p_area or f.service_area_id is null)
  order by (f.service_area_id is null) asc
  limit 1;
$$;

create or replace function public.resolve_service_area(p_lat double precision, p_lng double precision)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select a.id from public.service_areas a
  where a.is_active and public.haversine_m(a.center_lat, a.center_lng, p_lat, p_lng) <= a.radius_km * 1000
  order by public.haversine_m(a.center_lat, a.center_lng, p_lat, p_lng)
  limit 1;
$$;

create or replace function public.snapshot_from_config(c public.fare_configurations)
returns public.fare_snapshots language sql stable as $$
  select row(
    null::uuid, null::uuid, c.id, c.version, c.base_fare_kobo, c.rate_per_minute_kobo, c.minimum_fare_kobo,
    c.booking_fee_kobo, c.commission_bps, c.waiting_rate_per_minute_kobo, c.free_waiting_seconds,
    c.stationary_grace_seconds, c.movement_speed_threshold_mps, c.max_gps_accuracy_m,
    c.max_plausible_speed_mps, c.max_gps_gap_seconds, c.cancellation_fee_kobo, now()
  )::public.fare_snapshots;
$$;

-- ---------------------------------------------------------------------------
-- Movement meter (reference implementation: packages/core/src/meter.ts)
-- ---------------------------------------------------------------------------
create type public.meter_acc as (
  active_ms bigint,
  stationary_ms bigint,
  stationary_run_ms bigint,
  distance_m double precision,
  state public.meter_state,
  last_lat double precision,
  last_lng double precision,
  last_t timestamptz,
  accepted integer,
  rejected integer,
  speed_mismatches integer,
  flags text[],
  step_accepted boolean,
  step_moving boolean,
  step_rejection text
);

create or replace function public.new_meter()
returns public.meter_acc language sql immutable as $$
  select row(0, 0, 0, 0, 'idle', null, null, null, 0, 0, 0, '{}'::text[], null, null, null)::public.meter_acc;
$$;

create or replace function public.meter_step(
  m public.meter_acc,
  s public.fare_snapshots,
  p_lat double precision,
  p_lng double precision,
  p_t timestamptz,
  p_speed double precision,
  p_accuracy double precision,
  p_now timestamptz
) returns public.meter_acc language plpgsql immutable as $$
declare
  dt bigint;
  d double precision;
  seg_speed double precision;
  reported double precision;
  moving boolean;
  grace_ms bigint := s.stationary_grace_seconds::bigint * 1000;
  before_run bigint;
  countable bigint;
begin
  m.step_accepted := false;
  m.step_moving := null;
  m.step_rejection := null;

  if p_accuracy is not null and p_accuracy > s.max_gps_accuracy_m then
    m.rejected := m.rejected + 1;
    m.step_rejection := 'low_accuracy';
    return m;
  end if;
  if p_t > p_now + interval '30 seconds' then
    m.rejected := m.rejected + 1;
    m.step_rejection := 'future_timestamp';
    if not 'future_timestamp' = any (m.flags) then m.flags := array_append(m.flags, 'future_timestamp'); end if;
    return m;
  end if;

  if m.last_t is null then
    m.last_lat := p_lat; m.last_lng := p_lng; m.last_t := p_t;
    m.accepted := m.accepted + 1;
    m.state := 'moving';
    m.step_accepted := true;
    m.step_moving := false;
    return m;
  end if;

  if p_t <= m.last_t then
    m.rejected := m.rejected + 1;
    m.step_rejection := 'non_monotonic';
    return m;
  end if;

  dt := round(extract(epoch from (p_t - m.last_t)) * 1000)::bigint;
  d := public.haversine_m(m.last_lat, m.last_lng, p_lat, p_lng);
  seg_speed := d / (dt / 1000.0);

  if seg_speed > s.max_plausible_speed_mps and d > 2 * s.max_gps_accuracy_m then
    m.rejected := m.rejected + 1;
    m.step_rejection := 'impossible_jump';
    if not 'impossible_jump' = any (m.flags) then m.flags := array_append(m.flags, 'impossible_jump'); end if;
    return m;
  end if;

  reported := case when p_speed is not null and p_speed >= 0 then p_speed end;
  if reported is not null and reported > s.max_plausible_speed_mps then
    if not 'implausible_reported_speed' = any (m.flags) then m.flags := array_append(m.flags, 'implausible_reported_speed'); end if;
    reported := null;
  end if;

  if dt > s.max_gps_gap_seconds::bigint * 1000 then
    if not 'gps_gap' = any (m.flags) then m.flags := array_append(m.flags, 'gps_gap'); end if;
    moving := seg_speed >= s.movement_speed_threshold_mps;
  else
    moving := coalesce(reported, seg_speed) >= s.movement_speed_threshold_mps;
    if moving and reported is not null and dt >= 5000 and seg_speed < s.movement_speed_threshold_mps * 0.25 then
      moving := false;
      m.speed_mismatches := m.speed_mismatches + 1;
      if m.speed_mismatches >= 3 and not 'speed_mismatch' = any (m.flags) then
        m.flags := array_append(m.flags, 'speed_mismatch');
      end if;
    end if;
  end if;

  if moving then
    m.active_ms := m.active_ms + dt;
    m.distance_m := m.distance_m + d;
    m.stationary_run_ms := 0;
    m.state := 'moving';
  else
    before_run := m.stationary_run_ms;
    m.stationary_run_ms := m.stationary_run_ms + dt;
    countable := greatest(0, least(dt, grace_ms - before_run));
    m.active_ms := m.active_ms + countable;
    m.stationary_ms := m.stationary_ms + (dt - countable);
    m.state := case when m.stationary_run_ms >= grace_ms then 'paused' else 'grace' end;
  end if;

  m.last_lat := p_lat; m.last_lng := p_lng; m.last_t := p_t;
  m.accepted := m.accepted + 1;
  m.step_accepted := true;
  m.step_moving := moving;
  return m;
end $$;

-- ---------------------------------------------------------------------------
-- Account bootstrap
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(coalesce(new.raw_user_meta_data ->> 'phone', new.phone), '')
  )
  on conflict (id) do nothing;
  insert into public.user_roles (user_id, role) values (new.id, 'passenger') on conflict do nothing;
  insert into public.passenger_profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

create or replace function public.handle_user_email_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end $$;

create trigger on_auth_user_updated after update of email on auth.users
for each row execute function public.handle_user_email_change();
