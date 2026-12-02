-- WAKA database setup, part 1 of 2: schema, functions, security.
-- Paste into Supabase → SQL Editor → New query, and Run. Then run part 2.

-- ===== 20261201000001_schema.sql =====
-- WAKA — core schema
-- Money is always integer kobo (bigint). Durations in ms (bigint) or seconds (int).

create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('passenger', 'driver', 'admin');
create type public.admin_role as enum ('super_admin', 'admin', 'support', 'finance');
create type public.account_status as enum ('active', 'suspended');
create type public.driver_status as enum ('incomplete', 'pending_review', 'approved', 'rejected', 'suspended');
create type public.document_type as enum ('profile_photo', 'government_id', 'drivers_license', 'vehicle_photo', 'vehicle_ownership', 'insurance', 'other');
create type public.document_status as enum ('pending', 'approved', 'rejected');
create type public.vehicle_category as enum ('economy', 'comfort', 'executive', 'xl');
create type public.ride_request_status as enum ('searching', 'accepted', 'cancelled', 'no_drivers', 'expired');
create type public.offer_status as enum ('pending', 'accepted', 'declined', 'expired', 'cancelled');
create type public.trip_status as enum ('accepted', 'arrived', 'in_progress', 'awaiting_payment', 'completed', 'cancelled');
create type public.payment_status as enum ('pending', 'success', 'failed', 'refunded', 'abandoned');
create type public.payment_purpose as enum ('trip_fare', 'cancellation_fee');
create type public.transaction_type as enum ('trip_payment', 'commission', 'driver_earning', 'withdrawal', 'refund', 'cancellation_fee', 'adjustment');
create type public.withdrawal_status as enum ('pending', 'approved', 'rejected', 'paid');
create type public.ticket_status as enum ('open', 'in_progress', 'resolved', 'closed');
create type public.dispute_status as enum ('open', 'under_review', 'resolved', 'rejected');
create type public.meter_state as enum ('idle', 'moving', 'grace', 'paused');

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  email text,
  phone text check (phone is null or phone ~ '^\+?[0-9 ]{7,20}$'),
  phone_verified boolean not null default false,
  avatar_url text,
  account_status public.account_status not null default 'active',
  suspension_reason text,
  active_mode public.app_role not null default 'passenger' check (active_mode in ('passenger', 'driver')),
  intended_mode text check (intended_mode in ('passenger', 'driver', 'both')),
  onboarding_completed boolean not null default false,
  push_token text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();

create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.admin_users (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  admin_role public.admin_role not null default 'admin',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.passenger_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  rating_avg numeric(3, 2) not null default 5.00,
  rating_count integer not null default 0,
  emergency_contact_name text,
  emergency_contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger passenger_profiles_updated_at before update on public.passenger_profiles for each row execute function public.set_updated_at();

create table public.saved_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 40),
  address text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now()
);
create index saved_places_user_idx on public.saved_places (user_id);

-- ---------------------------------------------------------------------------
-- Drivers
-- ---------------------------------------------------------------------------
create table public.driver_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  status public.driver_status not null default 'incomplete',
  residential_address text,
  license_number text,
  license_expiry date,
  government_id_type text,
  government_id_number text,
  rejection_reason text,
  submitted_at timestamptz,
  approved_at timestamptz,
  reviewed_by uuid references public.profiles (id),
  is_online boolean not null default false,
  online_since timestamptz,
  rating_avg numeric(3, 2) not null default 5.00,
  rating_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index driver_profiles_status_idx on public.driver_profiles (status);
create index driver_profiles_online_idx on public.driver_profiles (is_online) where is_online;
create trigger driver_profiles_updated_at before update on public.driver_profiles for each row execute function public.set_updated_at();

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles (user_id) on delete cascade,
  make text not null,
  model text not null,
  year integer not null check (year between 1980 and 2100),
  color text not null,
  plate_number text not null,
  category public.vehicle_category not null default 'economy',
  photo_path text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vehicles_plate_unique on public.vehicles (upper(replace(plate_number, ' ', '')));
create unique index vehicles_one_active_per_driver on public.vehicles (driver_id) where is_active;
create trigger vehicles_updated_at before update on public.vehicles for each row execute function public.set_updated_at();

create table public.driver_documents (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles (user_id) on delete cascade,
  document_type public.document_type not null,
  storage_path text not null,
  status public.document_status not null default 'pending',
  expires_at date,
  review_note text,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index driver_documents_driver_idx on public.driver_documents (driver_id, document_type);

create table public.driver_locations (
  driver_id uuid primary key references public.driver_profiles (user_id) on delete cascade,
  location extensions.geography(point, 4326) not null,
  lat double precision not null,
  lng double precision not null,
  heading double precision,
  speed_mps double precision,
  accuracy_m double precision,
  updated_at timestamptz not null default now()
);
create index driver_locations_geo_idx on public.driver_locations using gist (location);

-- ---------------------------------------------------------------------------
-- Pricing and service areas
-- ---------------------------------------------------------------------------
create table public.service_areas (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  city text not null,
  center_lat double precision not null,
  center_lng double precision not null,
  radius_km numeric(6, 2) not null check (radius_km > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger service_areas_updated_at before update on public.service_areas for each row execute function public.set_updated_at();

-- Each change to pricing inserts a new immutable version; exactly one is
-- active per service area (null service area = platform default).
create table public.fare_configurations (
  id uuid primary key default gen_random_uuid(),
  service_area_id uuid references public.service_areas (id),
  version integer not null,
  is_active boolean not null default false,
  base_fare_kobo bigint not null default 0 check (base_fare_kobo >= 0),
  rate_per_minute_kobo bigint not null check (rate_per_minute_kobo > 0),
  minimum_fare_kobo bigint not null default 0 check (minimum_fare_kobo >= 0),
  booking_fee_kobo bigint not null default 0 check (booking_fee_kobo >= 0),
  commission_bps integer not null default 2000 check (commission_bps between 0 and 10000),
  waiting_rate_per_minute_kobo bigint not null default 0 check (waiting_rate_per_minute_kobo >= 0),
  free_waiting_seconds integer not null default 300 check (free_waiting_seconds >= 0),
  stationary_grace_seconds integer not null default 90 check (stationary_grace_seconds between 0 and 1800),
  movement_speed_threshold_mps numeric(5, 2) not null default 1.4 check (movement_speed_threshold_mps > 0),
  max_gps_accuracy_m numeric(6, 1) not null default 50 check (max_gps_accuracy_m > 0),
  max_plausible_speed_mps numeric(6, 1) not null default 55 check (max_plausible_speed_mps > 0),
  max_gps_gap_seconds integer not null default 60 check (max_gps_gap_seconds > 0),
  cancellation_fee_kobo bigint not null default 0 check (cancellation_fee_kobo >= 0),
  search_radius_km numeric(6, 2) not null default 5 check (search_radius_km > 0),
  offer_timeout_seconds integer not null default 30 check (offer_timeout_seconds between 5 and 300),
  offer_batch_size integer not null default 1 check (offer_batch_size between 1 and 10),
  notes text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (service_area_id, version)
);
create unique index fare_configurations_one_active
  on public.fare_configurations (coalesce(service_area_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where is_active;

-- ---------------------------------------------------------------------------
-- Rides
-- ---------------------------------------------------------------------------
create table public.ride_requests (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references public.profiles (id),
  pickup_lat double precision not null check (pickup_lat between -90 and 90),
  pickup_lng double precision not null check (pickup_lng between -180 and 180),
  pickup_address text not null,
  dropoff_lat double precision not null check (dropoff_lat between -90 and 90),
  dropoff_lng double precision not null check (dropoff_lng between -180 and 180),
  dropoff_address text not null,
  est_distance_m integer check (est_distance_m >= 0),
  est_duration_s integer check (est_duration_s >= 0),
  est_fare_kobo bigint,
  route_polyline text,
  vehicle_category public.vehicle_category,
  preferred_driver_id uuid references public.driver_profiles (user_id),
  service_area_id uuid references public.service_areas (id),
  fare_configuration_id uuid not null references public.fare_configurations (id),
  status public.ride_request_status not null default 'searching',
  attempts integer not null default 0,
  cancel_reason text,
  search_expires_at timestamptz not null default now() + interval '3 minutes',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ride_requests_passenger_idx on public.ride_requests (passenger_id, created_at desc);
create index ride_requests_status_idx on public.ride_requests (status) where status = 'searching';
create unique index ride_requests_one_searching_per_passenger on public.ride_requests (passenger_id) where status = 'searching';
create trigger ride_requests_updated_at before update on public.ride_requests for each row execute function public.set_updated_at();

create table public.ride_offers (
  id uuid primary key default gen_random_uuid(),
  ride_request_id uuid not null references public.ride_requests (id) on delete cascade,
  driver_id uuid not null references public.driver_profiles (user_id),
  status public.offer_status not null default 'pending',
  pickup_distance_m integer,
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  unique (ride_request_id, driver_id)
);
create index ride_offers_driver_pending_idx on public.ride_offers (driver_id) where status = 'pending';

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  ride_request_id uuid not null unique references public.ride_requests (id),
  passenger_id uuid not null references public.profiles (id),
  driver_id uuid not null references public.driver_profiles (user_id),
  vehicle_id uuid references public.vehicles (id),
  status public.trip_status not null default 'accepted',
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  pickup_address text not null,
  dropoff_lat double precision not null,
  dropoff_lng double precision not null,
  dropoff_address text not null,
  route_polyline text,
  accepted_at timestamptz not null default now(),
  approaching_notified_at timestamptz,
  arrived_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id),
  cancel_reason text,
  -- live meter (maintained only by public.ingest_trip_locations / finalize)
  meter_state public.meter_state not null default 'idle',
  active_ms bigint not null default 0,
  stationary_ms bigint not null default 0,
  stationary_run_ms bigint not null default 0,
  distance_m numeric(12, 2) not null default 0,
  last_lat double precision,
  last_lng double precision,
  last_point_at timestamptz,
  meter_updated_at timestamptz,
  accepted_points integer not null default 0,
  rejected_points integer not null default 0,
  speed_mismatches integer not null default 0,
  current_fare_kobo bigint not null default 0,
  -- final fare (written once when the trip ends)
  waiting_ms bigint,
  base_fare_kobo bigint,
  metered_fare_kobo bigint,
  waiting_fee_kobo bigint,
  booking_fee_kobo bigint,
  minimum_fare_applied boolean,
  total_fare_kobo bigint,
  commission_kobo bigint,
  driver_earning_kobo bigint,
  cancellation_fee_kobo bigint,
  is_flagged boolean not null default false,
  flag_reasons text[] not null default '{}',
  flag_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (total_fare_kobo is null or total_fare_kobo >= 0),
  check (commission_kobo is null or driver_earning_kobo is null or commission_kobo + driver_earning_kobo = total_fare_kobo)
);
create index trips_passenger_idx on public.trips (passenger_id, created_at desc);
create index trips_driver_idx on public.trips (driver_id, created_at desc);
create index trips_status_idx on public.trips (status);
create unique index trips_one_active_per_driver on public.trips (driver_id) where status in ('accepted', 'arrived', 'in_progress');
create unique index trips_one_active_per_passenger on public.trips (passenger_id) where status in ('accepted', 'arrived', 'in_progress');
create trigger trips_updated_at before update on public.trips for each row execute function public.set_updated_at();

create table public.fare_snapshots (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null unique references public.trips (id) on delete cascade,
  fare_configuration_id uuid not null references public.fare_configurations (id),
  version integer not null,
  base_fare_kobo bigint not null,
  rate_per_minute_kobo bigint not null,
  minimum_fare_kobo bigint not null,
  booking_fee_kobo bigint not null,
  commission_bps integer not null,
  waiting_rate_per_minute_kobo bigint not null,
  free_waiting_seconds integer not null,
  stationary_grace_seconds integer not null,
  movement_speed_threshold_mps numeric(5, 2) not null,
  max_gps_accuracy_m numeric(6, 1) not null,
  max_plausible_speed_mps numeric(6, 1) not null,
  max_gps_gap_seconds integer not null,
  cancellation_fee_kobo bigint not null,
  created_at timestamptz not null default now()
);

create table public.trip_locations (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  recorded_at timestamptz not null,
  received_at timestamptz not null default now(),
  lat double precision not null,
  lng double precision not null,
  speed_mps double precision,
  accuracy_m double precision,
  heading double precision,
  is_valid boolean not null,
  is_moving boolean,
  rejection_reason text,
  source text not null default 'device' check (source in ('device', 'simulator')),
  unique (trip_id, recorded_at)
);
create index trip_locations_trip_idx on public.trip_locations (trip_id, recorded_at);

create table public.trip_events (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  event_type text not null,
  actor_id uuid references public.profiles (id),
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index trip_events_trip_idx on public.trip_events (trip_id, created_at);

-- ---------------------------------------------------------------------------
-- Payments and ledger
-- ---------------------------------------------------------------------------
create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null default 'paystack',
  brand text,
  last4 text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  exp_month text,
  exp_year text,
  bank text,
  signature text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, provider, signature)
);
create index payment_methods_user_idx on public.payment_methods (user_id);

-- Reusable provider tokens. No RLS policies: only service-role code may read.
create table public.payment_method_secrets (
  payment_method_id uuid primary key references public.payment_methods (id) on delete cascade,
  authorization_code text not null,
  customer_email text not null,
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id),
  passenger_id uuid not null references public.profiles (id),
  purpose public.payment_purpose not null default 'trip_fare',
  amount_kobo bigint not null check (amount_kobo > 0),
  currency text not null default 'NGN',
  provider text not null check (provider in ('paystack', 'simulated')),
  reference text not null unique,
  status public.payment_status not null default 'pending',
  payment_method_id uuid references public.payment_methods (id),
  authorization_url text,
  access_code text,
  channel text,
  provider_response jsonb,
  failure_reason text,
  paid_at timestamptz,
  refunded_kobo bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payments_trip_idx on public.payments (trip_id);
create index payments_passenger_idx on public.payments (passenger_id, created_at desc);
create index payments_status_idx on public.payments (status);
create unique index payments_one_success_per_trip_purpose on public.payments (trip_id, purpose) where status in ('success', 'refunded');
create trigger payments_updated_at before update on public.payments for each row execute function public.set_updated_at();

create table public.withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles (user_id),
  amount_kobo bigint not null check (amount_kobo > 0),
  bank_name text not null,
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name text not null,
  status public.withdrawal_status not null default 'pending',
  admin_note text,
  payout_reference text,
  processed_by uuid references public.profiles (id),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index withdrawal_requests_driver_idx on public.withdrawal_requests (driver_id, created_at desc);
create trigger withdrawal_requests_updated_at before update on public.withdrawal_requests for each row execute function public.set_updated_at();

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id),
  trip_id uuid references public.trips (id),
  payment_id uuid references public.payments (id),
  withdrawal_id uuid references public.withdrawal_requests (id),
  type public.transaction_type not null,
  direction text not null check (direction in ('credit', 'debit')),
  amount_kobo bigint not null check (amount_kobo >= 0),
  description text not null,
  created_at timestamptz not null default now()
);
create index transactions_user_idx on public.transactions (user_id, created_at desc);
create index transactions_created_idx on public.transactions (created_at desc);

create table public.driver_earnings (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles (user_id),
  trip_id uuid not null unique references public.trips (id),
  payment_id uuid not null references public.payments (id),
  gross_kobo bigint not null,
  commission_kobo bigint not null,
  net_kobo bigint not null,
  created_at timestamptz not null default now(),
  check (gross_kobo = commission_kobo + net_kobo)
);
create index driver_earnings_driver_idx on public.driver_earnings (driver_id, created_at desc);

create table public.platform_commissions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null unique references public.trips (id),
  payment_id uuid not null references public.payments (id),
  amount_kobo bigint not null,
  commission_bps integer not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Engagement, support, governance
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}',
  read_at timestamptz,
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.ratings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id),
  rater_id uuid not null references public.profiles (id),
  ratee_id uuid not null references public.profiles (id),
  rater_role public.app_role not null check (rater_role in ('passenger', 'driver')),
  score integer not null check (score between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  unique (trip_id, rater_id)
);
create index ratings_ratee_idx on public.ratings (ratee_id);

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  trip_id uuid references public.trips (id),
  category text not null default 'general' check (category in ('general', 'payment', 'trip', 'safety', 'account', 'driver_application', 'report_user')),
  subject text not null check (char_length(subject) between 3 and 140),
  message text not null check (char_length(message) between 3 and 4000),
  status public.ticket_status not null default 'open',
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assigned_to uuid references public.profiles (id),
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_status_idx on public.support_tickets (status, created_at desc);
create trigger support_tickets_updated_at before update on public.support_tickets for each row execute function public.set_updated_at();

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id),
  raised_by uuid not null references public.profiles (id),
  ticket_id uuid references public.support_tickets (id),
  reason text not null,
  description text,
  status public.dispute_status not null default 'open',
  decision text,
  refund_kobo bigint not null default 0 check (refund_kobo >= 0),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index disputes_one_open_per_trip_user on public.disputes (trip_id, raised_by) where status in ('open', 'under_review');
create trigger disputes_updated_at before update on public.disputes for each row execute function public.set_updated_at();

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  action text not null,
  entity_type text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

-- Non-secret application settings, readable by signed-in users.
create table public.app_settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);

-- Simple per-user rate limiting buckets for sensitive RPCs.
create table public.rate_limits (
  user_id uuid not null,
  action text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (user_id, action, window_start)
);

-- ===== 20261201000002_core_functions.sql =====
-- WAKA — helpers, movement meter, fare maths, account bootstrap.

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

-- ===== 20261201000003_ride_functions.sql =====
-- WAKA — user, driver, ride, trip and payment RPCs.
-- Every state change goes through these SECURITY DEFINER functions; clients
-- have read-only access to the underlying tables via RLS.

-- ---------------------------------------------------------------------------
-- Session context and modes
-- ---------------------------------------------------------------------------
create or replace function public.get_my_context()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then return null; end if;
  select jsonb_build_object(
    'profile', to_jsonb(p) - 'push_token',
    'roles', coalesce((select jsonb_agg(r.role) from public.user_roles r where r.user_id = uid), '[]'),
    'is_admin', public.is_admin(uid),
    'driver', (select to_jsonb(d) from public.driver_profiles d where d.user_id = uid),
    'vehicle', (select to_jsonb(v) from public.vehicles v where v.driver_id = uid and v.is_active),
    'active_trip_id', (select t.id from public.trips t where (t.passenger_id = uid or t.driver_id = uid)
                         and t.status in ('accepted', 'arrived', 'in_progress', 'awaiting_payment')
                         order by t.created_at desc limit 1),
    'active_request_id', (select r.id from public.ride_requests r where r.passenger_id = uid and r.status = 'searching' limit 1),
    'simulation_enabled', public.simulation_enabled(),
    'payments_mode', coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated'),
    'unread_notifications', (select count(*) from public.notifications n where n.user_id = uid and n.read_at is null)
  ) into result
  from public.profiles p where p.id = uid;
  return result;
end $$;

create or replace function public.update_my_profile(p_full_name text default null, p_phone text default null, p_avatar_url text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  update public.profiles set
    full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
    phone = case when p_phone is null then phone else nullif(trim(p_phone), '') end,
    phone_verified = case when p_phone is not null and p_phone is distinct from phone then false else phone_verified end,
    avatar_url = coalesce(p_avatar_url, avatar_url)
  where id = uid;
end $$;

create or replace function public.register_push_token(p_token text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.profiles set push_token = nullif(p_token, '') where id = auth.uid();
$$;

create or replace function public.complete_onboarding(p_full_name text, p_phone text, p_intended_mode text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if p_intended_mode not in ('passenger', 'driver', 'both') then
    raise exception 'Choose passenger, driver or both';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Please enter your full name';
  end if;
  update public.profiles
     set full_name = trim(p_full_name), phone = nullif(trim(p_phone), ''), intended_mode = p_intended_mode,
         onboarding_completed = true
   where id = uid;
  if p_intended_mode in ('driver', 'both') then
    insert into public.driver_profiles (user_id) values (uid) on conflict do nothing;
  end if;
  return public.get_my_context();
end $$;

-- Switch between Passenger and Driver mode. Driver mode requires approval.
create or replace function public.set_active_mode(p_mode public.app_role)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  st public.driver_status;
begin
  if p_mode = 'admin' then raise exception 'Invalid mode'; end if;
  if p_mode = 'driver' then
    select status into st from public.driver_profiles where user_id = uid;
    if st is null then
      raise exception 'Register as a driver first' using errcode = 'P0001', hint = 'register_driver';
    elsif st <> 'approved' then
      raise exception 'Driver mode unlocks once your application is approved (status: %)', replace(st::text, '_', ' ')
        using errcode = 'P0001', hint = 'driver_not_approved';
    end if;
  else
    if exists (select 1 from public.trips where driver_id = uid and status in ('accepted', 'arrived', 'in_progress')) then
      raise exception 'Finish your active trip before switching to passenger mode';
    end if;
    update public.driver_profiles set is_online = false, online_since = null where user_id = uid and is_online;
  end if;
  update public.profiles set active_mode = p_mode where id = uid;
  return public.get_my_context();
end $$;

-- ---------------------------------------------------------------------------
-- Driver registration
-- ---------------------------------------------------------------------------
create or replace function public.save_driver_application(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  st public.driver_status;
  vid uuid;
begin
  insert into public.driver_profiles (user_id) values (uid) on conflict do nothing;
  select status into st from public.driver_profiles where user_id = uid for update;
  if st not in ('incomplete', 'rejected') then
    raise exception 'Your application is % and can no longer be edited', replace(st::text, '_', ' ');
  end if;

  update public.driver_profiles set
    residential_address = coalesce(p ->> 'residential_address', residential_address),
    license_number = coalesce(p ->> 'license_number', license_number),
    license_expiry = coalesce((p ->> 'license_expiry')::date, license_expiry),
    government_id_type = coalesce(p ->> 'government_id_type', government_id_type),
    government_id_number = coalesce(p ->> 'government_id_number', government_id_number)
  where user_id = uid;

  if p ? 'full_name' or p ? 'phone' then
    update public.profiles set
      full_name = coalesce(nullif(trim(p ->> 'full_name'), ''), full_name),
      phone = coalesce(nullif(trim(p ->> 'phone'), ''), phone)
    where id = uid;
  end if;

  if p ? 'vehicle' then
    select id into vid from public.vehicles where driver_id = uid and is_active;
    if vid is null then
      insert into public.vehicles (driver_id, make, model, year, color, plate_number, category, photo_path)
      values (uid, p #>> '{vehicle,make}', p #>> '{vehicle,model}', (p #>> '{vehicle,year}')::int,
              p #>> '{vehicle,color}', upper(trim(p #>> '{vehicle,plate_number}')),
              coalesce((p #>> '{vehicle,category}')::public.vehicle_category, 'economy'), p #>> '{vehicle,photo_path}');
    else
      update public.vehicles set
        make = coalesce(p #>> '{vehicle,make}', make),
        model = coalesce(p #>> '{vehicle,model}', model),
        year = coalesce((p #>> '{vehicle,year}')::int, year),
        color = coalesce(p #>> '{vehicle,color}', color),
        plate_number = coalesce(upper(trim(p #>> '{vehicle,plate_number}')), plate_number),
        category = coalesce((p #>> '{vehicle,category}')::public.vehicle_category, category),
        photo_path = coalesce(p #>> '{vehicle,photo_path}', photo_path)
      where id = vid;
    end if;
  end if;
  return public.get_my_context();
exception when unique_violation then
  raise exception 'That registration number is already registered to another vehicle';
end $$;

create or replace function public.add_driver_document(p_type public.document_type, p_storage_path text, p_expires_at date default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  st public.driver_status;
  doc_id uuid;
begin
  select status into st from public.driver_profiles where user_id = uid;
  if st is null then raise exception 'Start your driver application first'; end if;
  if st not in ('incomplete', 'rejected', 'approved') then
    raise exception 'Documents cannot be changed while your application is %', replace(st::text, '_', ' ');
  end if;
  if split_part(p_storage_path, '/', 1) <> uid::text then
    raise exception 'Invalid document path';
  end if;
  -- Replace the previous upload of the same type (keeps history clean for review).
  delete from public.driver_documents where driver_id = uid and document_type = p_type and status <> 'approved' and p_type <> 'other';
  insert into public.driver_documents (driver_id, document_type, storage_path, expires_at)
  values (uid, p_type, p_storage_path, p_expires_at) returning id into doc_id;
  return doc_id;
end $$;

create or replace function public.driver_application_checklist(uid uuid default auth.uid())
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  d public.driver_profiles;
  p public.profiles;
  required text[];
  missing text[] := '{}';
  t text;
begin
  if uid is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  select * into d from public.driver_profiles where user_id = uid;
  select * into p from public.profiles where id = uid;
  select coalesce(array(select jsonb_array_elements_text(public.get_setting('required_documents'))),
                  array['profile_photo', 'government_id', 'drivers_license', 'vehicle_photo', 'insurance'])
    into required;
  if coalesce(p.full_name, '') = '' then missing := array_append(missing, 'full_name'); end if;
  if p.phone is null then missing := array_append(missing, 'phone'); end if;
  if d.residential_address is null then missing := array_append(missing, 'residential_address'); end if;
  if d.license_number is null then missing := array_append(missing, 'license_number'); end if;
  if d.license_expiry is null then missing := array_append(missing, 'license_expiry');
  elsif d.license_expiry < current_date then missing := array_append(missing, 'license_expired'); end if;
  if d.government_id_number is null then missing := array_append(missing, 'government_id_number'); end if;
  if not exists (select 1 from public.vehicles v where v.driver_id = uid and v.is_active) then
    missing := array_append(missing, 'vehicle');
  end if;
  foreach t in array required loop
    if not exists (select 1 from public.driver_documents x where x.driver_id = uid and x.document_type::text = t) then
      missing := array_append(missing, ('document:' || t));
    end if;
  end loop;
  return jsonb_build_object('status', d.status, 'missing', to_jsonb(missing), 'required_documents', to_jsonb(required),
                            'complete', cardinality(missing) = 0);
end $$;

create or replace function public.submit_driver_application()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  chk jsonb;
  st public.driver_status;
begin
  select status into st from public.driver_profiles where user_id = uid for update;
  if st is null then raise exception 'Start your driver application first'; end if;
  if st not in ('incomplete', 'rejected') then
    raise exception 'Application already %', replace(st::text, '_', ' ');
  end if;
  chk := public.driver_application_checklist(uid);
  if not (chk ->> 'complete')::boolean then
    raise exception 'Application incomplete: %', (select string_agg(x, ', ') from jsonb_array_elements_text(chk -> 'missing') x);
  end if;
  update public.driver_profiles set status = 'pending_review', submitted_at = now(), rejection_reason = null where user_id = uid;
  perform public.notify_user(uid, 'driver_application', 'Application received',
    'We are reviewing your documents. You will be notified once approved.');
  perform public.notify_admins('driver_registration', 'New driver application',
    (select full_name from public.profiles where id = uid) || ' submitted a driver application.', jsonb_build_object('driver_id', uid));
  return public.get_my_context();
end $$;

-- ---------------------------------------------------------------------------
-- Driver availability and location
-- ---------------------------------------------------------------------------
create or replace function public.driver_set_online(p_online boolean, p_lat double precision default null, p_lng double precision default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
begin
  if p_online then
    if not public.is_approved_driver(uid) then
      raise exception 'Only approved drivers can go online' using errcode = '42501';
    end if;
    if not exists (select 1 from public.vehicles where driver_id = uid and is_active) then
      raise exception 'Add an active vehicle before going online';
    end if;
    if p_lat is null or p_lng is null then
      raise exception 'Your location is required to go online';
    end if;
    perform public.upsert_driver_location(uid, p_lat, p_lng, null, null, null);
    update public.driver_profiles set is_online = true, online_since = coalesce(online_since, now()) where user_id = uid;
    update public.profiles set active_mode = 'driver' where id = uid;
  else
    update public.driver_profiles set is_online = false, online_since = null where user_id = uid;
    -- Release any requests waiting on this driver so they move on immediately.
    update public.ride_offers set status = 'declined', responded_at = now()
      where driver_id = uid and status = 'pending';
    perform public.dispatch_offers(r.id) from public.ride_requests r
      where r.status = 'searching' and exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = uid);
  end if;
  return jsonb_build_object('is_online', p_online);
end $$;

create or replace function public.upsert_driver_location(
  p_driver uuid, p_lat double precision, p_lng double precision,
  p_heading double precision, p_speed double precision, p_accuracy double precision)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid coordinates';
  end if;
  insert into public.driver_locations (driver_id, location, lat, lng, heading, speed_mps, accuracy_m, updated_at)
  values (p_driver, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_lat, p_lng, p_heading, p_speed, p_accuracy, now())
  on conflict (driver_id) do update set
    location = excluded.location, lat = excluded.lat, lng = excluded.lng, heading = excluded.heading,
    speed_mps = excluded.speed_mps, accuracy_m = excluded.accuracy_m, updated_at = now();
end $$;

create or replace function public.update_driver_location(
  p_lat double precision, p_lng double precision,
  p_heading double precision default null, p_speed double precision default null, p_accuracy double precision default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
begin
  if not public.is_approved_driver(uid) then
    raise exception 'Only approved drivers share location' using errcode = '42501';
  end if;
  perform public.upsert_driver_location(uid, p_lat, p_lng, p_heading, p_speed, p_accuracy);
  -- "Driver approaching" notification, once per trip.
  select * into t from public.trips where driver_id = uid and status = 'accepted' and approaching_notified_at is null;
  if found and public.haversine_m(p_lat, p_lng, t.pickup_lat, t.pickup_lng) < 500 then
    update public.trips set approaching_notified_at = now() where id = t.id;
    perform public.notify_user(t.passenger_id, 'driver_approaching', 'Your driver is almost here',
      'Your driver is less than 500 m from the pickup point.', jsonb_build_object('trip_id', t.id));
    perform public.log_trip_event(t.id, 'driver_approaching');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Discovery and estimates
-- ---------------------------------------------------------------------------
create or replace function public.nearby_drivers(
  p_lat double precision, p_lng double precision, p_radius_km numeric default null, p_category public.vehicle_category default null)
returns table (
  driver_id uuid, full_name text, avatar_url text, rating numeric, rating_count integer,
  vehicle_make text, vehicle_model text, vehicle_color text, plate_number text, vehicle_category public.vehicle_category,
  lat double precision, lng double precision, heading double precision, distance_m integer, eta_seconds integer)
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare
  radius numeric;
begin
  perform public.assert_active_user();
  radius := coalesce(p_radius_km, (public.active_fare_config(public.resolve_service_area(p_lat, p_lng))).search_radius_km, 5);
  return query
  select d.user_id,
         split_part(p.full_name, ' ', 1) || coalesce(' ' || left(nullif(split_part(p.full_name, ' ', 2), ''), 1) || '.', ''),
         p.avatar_url, d.rating_avg, d.rating_count,
         v.make, v.model, v.color, v.plate_number, v.category,
         -- Coarsen idle driver positions (~100 m) to protect driver privacy.
         round(l.lat::numeric, 3)::double precision, round(l.lng::numeric, 3)::double precision, l.heading,
         round(st_distance(l.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography))::int,
         -- road factor 1.3, 25 km/h city average
         round(st_distance(l.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) * 1.3 / 6.94)::int
  from public.driver_profiles d
  join public.profiles p on p.id = d.user_id and p.account_status = 'active'
  join public.driver_locations l on l.driver_id = d.user_id and l.updated_at > now() - interval '5 minutes'
  join public.vehicles v on v.driver_id = d.user_id and v.is_active
  where d.status = 'approved' and d.is_online
    and d.user_id <> auth.uid()
    and (p_category is null or v.category = p_category)
    and not exists (select 1 from public.trips t where t.driver_id = d.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
    and st_dwithin(l.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, radius * 1000)
  order by 14
  limit 20;
end $$;

create or replace function public.estimate_ride(
  p_pickup_lat double precision, p_pickup_lng double precision,
  p_dropoff_lat double precision, p_dropoff_lng double precision,
  p_est_duration_s integer default null, p_est_distance_m integer default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  cfg public.fare_configurations;
  dist integer;
  dur integer;
  b jsonb;
begin
  cfg := public.active_fare_config(public.resolve_service_area(p_pickup_lat, p_pickup_lng));
  if cfg.id is null then raise exception 'Pricing is not configured'; end if;
  dist := coalesce(p_est_distance_m, round(public.haversine_m(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng) * 1.3)::int);
  dur := coalesce(p_est_duration_s, round(dist / 6.94)::int);
  b := public.compute_fare_breakdown(dur::bigint * 1000, 0, public.snapshot_from_config(cfg));
  return jsonb_build_object(
    'est_distance_m', dist, 'est_duration_s', dur, 'est_fare_kobo', b -> 'total_kobo', 'breakdown', b,
    'fare_configuration_id', cfg.id, 'rate_per_minute_kobo', cfg.rate_per_minute_kobo,
    'base_fare_kobo', cfg.base_fare_kobo, 'booking_fee_kobo', cfg.booking_fee_kobo,
    'minimum_fare_kobo', cfg.minimum_fare_kobo, 'search_radius_km', cfg.search_radius_km);
end $$;

-- ---------------------------------------------------------------------------
-- Matching
-- ---------------------------------------------------------------------------
-- Offer the request to the next most suitable driver(s). Internal.
create or replace function public.dispatch_offers(p_request_id uuid)
returns public.ride_request_status language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  r public.ride_requests;
  cfg public.fare_configurations;
  cand record;
  n integer := 0;
  pickup geography;
begin
  select * into r from public.ride_requests where id = p_request_id for update;
  if r.status <> 'searching' then return r.status; end if;
  select * into cfg from public.fare_configurations where id = r.fare_configuration_id;

  if exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.status = 'pending' and o.expires_at > now()) then
    return r.status;
  end if;

  if now() > r.search_expires_at then
    update public.ride_requests set status = 'no_drivers' where id = r.id;
    perform public.notify_user(r.passenger_id, 'no_drivers', 'No drivers available',
      'We could not find a driver nearby. Please try again in a few minutes.', jsonb_build_object('ride_request_id', r.id));
    return 'no_drivers';
  end if;

  pickup := st_setsrid(st_makepoint(r.pickup_lng, r.pickup_lat), 4326)::geography;

  for cand in
    select d.user_id, round(st_distance(l.location, pickup))::int as dist
    from public.driver_profiles d
    join public.profiles p on p.id = d.user_id and p.account_status = 'active'
    join public.driver_locations l on l.driver_id = d.user_id and l.updated_at > now() - interval '5 minutes'
    join public.vehicles v on v.driver_id = d.user_id and v.is_active
    where d.status = 'approved' and d.is_online
      and d.user_id <> r.passenger_id
      and (r.vehicle_category is null or v.category = r.vehicle_category)
      and (r.preferred_driver_id is null or d.user_id = r.preferred_driver_id
           or exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = r.preferred_driver_id))
      and not exists (select 1 from public.trips t where t.driver_id = d.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
      and not exists (select 1 from public.ride_offers o where o.driver_id = d.user_id and o.status = 'pending' and o.expires_at > now())
      and not exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = d.user_id)
      and st_dwithin(l.location, pickup, cfg.search_radius_km * 1000)
    order by (d.user_id = r.preferred_driver_id) desc nulls last, dist asc, d.online_since asc nulls last
    limit case when r.preferred_driver_id is not null
                and not exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = r.preferred_driver_id)
               then 1 else cfg.offer_batch_size end
  loop
    insert into public.ride_offers (ride_request_id, driver_id, pickup_distance_m, expires_at)
    values (r.id, cand.user_id, cand.dist, now() + make_interval(secs => cfg.offer_timeout_seconds));
    perform public.notify_user(cand.user_id, 'ride_request', 'New ride request',
      'Pickup: ' || r.pickup_address || ' (' || round(cand.dist / 1000.0, 1) || ' km away)',
      jsonb_build_object('ride_request_id', r.id));
    n := n + 1;
  end loop;

  if n = 0 then
    update public.ride_requests set status = 'no_drivers' where id = r.id;
    perform public.notify_user(r.passenger_id, 'no_drivers', 'No drivers available',
      'All nearby drivers are busy right now. Please try again shortly.', jsonb_build_object('ride_request_id', r.id));
    return 'no_drivers';
  end if;
  update public.ride_requests set attempts = attempts + n where id = r.id;
  return 'searching';
end $$;

-- Expire overdue offers and re-dispatch. Called lazily by clients and by pg_cron.
create or replace function public.expire_stale_offers()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  rid uuid;
  n integer := 0;
begin
  for rid in
    with expired as (
      update public.ride_offers set status = 'expired', responded_at = now()
      where status = 'pending' and expires_at <= now()
      returning ride_request_id
    )
    select distinct ride_request_id from expired
    union
    select id from public.ride_requests where status = 'searching' and search_expires_at < now()
  loop
    perform public.dispatch_offers(rid);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.request_ride(
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_est_duration_s integer default null, p_est_distance_m integer default null,
  p_route_polyline text default null, p_preferred_driver_id uuid default null,
  p_vehicle_category public.vehicle_category default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  est jsonb;
  area uuid;
  rid uuid;
  st public.ride_request_status;
begin
  perform public.check_rate_limit('request_ride', 10, 600);
  if exists (select 1 from public.trips where passenger_id = uid and status in ('accepted', 'arrived', 'in_progress', 'awaiting_payment')) then
    raise exception 'You already have a trip in progress or awaiting payment';
  end if;
  if exists (select 1 from public.ride_requests where passenger_id = uid and status = 'searching') then
    raise exception 'You already have an active ride request';
  end if;
  if public.haversine_m(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng) < 50 then
    raise exception 'Pickup and destination are too close together';
  end if;
  if p_preferred_driver_id = uid then raise exception 'You cannot request a ride from yourself'; end if;

  area := public.resolve_service_area(p_pickup_lat, p_pickup_lng);
  est := public.estimate_ride(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng, p_est_duration_s, p_est_distance_m);

  insert into public.ride_requests (
    passenger_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
    est_distance_m, est_duration_s, est_fare_kobo, route_polyline, vehicle_category, preferred_driver_id,
    service_area_id, fare_configuration_id)
  values (
    uid, p_pickup_lat, p_pickup_lng, left(p_pickup_address, 300), p_dropoff_lat, p_dropoff_lng, left(p_dropoff_address, 300),
    (est ->> 'est_distance_m')::int, (est ->> 'est_duration_s')::int, (est ->> 'est_fare_kobo')::bigint,
    p_route_polyline, p_vehicle_category, p_preferred_driver_id, area, (est ->> 'fare_configuration_id')::uuid)
  returning id into rid;

  st := public.dispatch_offers(rid);
  return jsonb_build_object('ride_request_id', rid, 'status', st, 'estimate', est);
end $$;

create or replace function public.get_ride_request_status(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  r public.ride_requests;
begin
  select * into r from public.ride_requests where id = p_request_id;
  if r.id is null or (r.passenger_id <> uid and not public.is_admin(uid)) then
    raise exception 'Ride request not found' using errcode = 'P0002';
  end if;
  if r.status = 'searching' then
    update public.ride_offers set status = 'expired', responded_at = now()
     where ride_request_id = r.id and status = 'pending' and expires_at <= now();
    perform public.dispatch_offers(r.id);
    select * into r from public.ride_requests where id = p_request_id;
  end if;
  return jsonb_build_object(
    'id', r.id, 'status', r.status, 'attempts', r.attempts,
    'trip_id', (select t.id from public.trips t where t.ride_request_id = r.id),
    'pending_offers', (select count(*) from public.ride_offers o where o.ride_request_id = r.id and o.status = 'pending'),
    'search_expires_at', r.search_expires_at);
end $$;

create or replace function public.cancel_ride_request(p_request_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  r public.ride_requests;
begin
  select * into r from public.ride_requests where id = p_request_id for update;
  if r.id is null or r.passenger_id <> uid then raise exception 'Ride request not found'; end if;
  if r.status <> 'searching' and r.status <> 'no_drivers' then
    raise exception 'This request can no longer be cancelled here';
  end if;
  update public.ride_requests set status = 'cancelled', cancel_reason = coalesce(p_reason, 'Cancelled by passenger') where id = r.id;
  update public.ride_offers set status = 'cancelled', responded_at = now() where ride_request_id = r.id and status = 'pending';
end $$;

-- Offers visible to the calling driver (also triggers lazy expiry).
create or replace function public.get_my_offers()
returns table (
  offer_id uuid, ride_request_id uuid, expires_at timestamptz, pickup_distance_m integer,
  pickup_address text, pickup_lat double precision, pickup_lng double precision,
  dropoff_address text, dropoff_lat double precision, dropoff_lng double precision,
  est_duration_s integer, est_distance_m integer, est_fare_kobo bigint,
  passenger_name text, passenger_rating numeric, rate_per_minute_kobo bigint)
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  perform public.expire_stale_offers();
  return query
  select o.id, r.id, o.expires_at, o.pickup_distance_m, r.pickup_address, r.pickup_lat, r.pickup_lng,
         r.dropoff_address, r.dropoff_lat, r.dropoff_lng, r.est_duration_s, r.est_distance_m, r.est_fare_kobo,
         split_part(p.full_name, ' ', 1), pp.rating_avg, f.rate_per_minute_kobo
  from public.ride_offers o
  join public.ride_requests r on r.id = o.ride_request_id and r.status = 'searching'
  join public.profiles p on p.id = r.passenger_id
  left join public.passenger_profiles pp on pp.user_id = r.passenger_id
  join public.fare_configurations f on f.id = r.fare_configuration_id
  where o.driver_id = uid and o.status = 'pending' and o.expires_at > now()
  order by o.offered_at;
end $$;

-- Accept or decline. Acceptance is atomic: the request row is locked and
-- only a request still in 'searching' can be assigned.
create or replace function public.respond_to_offer(p_offer_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  o public.ride_offers;
  r public.ride_requests;
  cfg public.fare_configurations;
  vid uuid;
  tid uuid;
  snap public.fare_snapshots;
begin
  select * into o from public.ride_offers where id = p_offer_id;
  if o.id is null or o.driver_id <> uid then raise exception 'Ride request not found' using errcode = 'P0002'; end if;
  -- Lock the request first, then re-read the offer under the lock.
  select * into r from public.ride_requests where id = o.ride_request_id for update;
  select * into o from public.ride_offers where id = p_offer_id for update;

  if o.status <> 'pending' then
    raise exception 'This ride request is no longer available' using errcode = 'P0001', hint = 'offer_unavailable';
  end if;
  if o.expires_at <= now() then
    update public.ride_offers set status = 'expired', responded_at = now() where id = o.id;
    perform public.dispatch_offers(r.id);
    raise exception 'This ride request has expired' using errcode = 'P0001', hint = 'offer_expired';
  end if;

  if not p_accept then
    update public.ride_offers set status = 'declined', responded_at = now() where id = o.id;
    perform public.dispatch_offers(r.id);
    return jsonb_build_object('accepted', false);
  end if;

  if not public.is_approved_driver(uid) then
    raise exception 'Only approved drivers can accept rides' using errcode = '42501';
  end if;
  if not exists (select 1 from public.driver_profiles where user_id = uid and is_online) then
    raise exception 'Go online to accept rides';
  end if;
  if exists (select 1 from public.trips where driver_id = uid and status in ('accepted', 'arrived', 'in_progress')) then
    raise exception 'You already have an active trip';
  end if;
  if r.status <> 'searching' then
    update public.ride_offers set status = 'cancelled', responded_at = now() where id = o.id;
    raise exception 'This ride has already been taken by another driver' using errcode = 'P0001', hint = 'offer_unavailable';
  end if;

  select id into vid from public.vehicles where driver_id = uid and is_active;
  select * into cfg from public.fare_configurations where id = r.fare_configuration_id;

  update public.ride_requests set status = 'accepted' where id = r.id;
  update public.ride_offers set status = 'accepted', responded_at = now() where id = o.id;
  update public.ride_offers set status = 'cancelled', responded_at = now()
   where ride_request_id = r.id and id <> o.id and status = 'pending';

  insert into public.trips (ride_request_id, passenger_id, driver_id, vehicle_id, pickup_lat, pickup_lng, pickup_address,
                            dropoff_lat, dropoff_lng, dropoff_address, route_polyline)
  values (r.id, r.passenger_id, uid, vid, r.pickup_lat, r.pickup_lng, r.pickup_address,
          r.dropoff_lat, r.dropoff_lng, r.dropoff_address, r.route_polyline)
  returning id into tid;

  -- Lock in the pricing that was quoted when the passenger requested.
  snap := public.snapshot_from_config(cfg);
  snap.id := gen_random_uuid();
  snap.trip_id := tid;
  insert into public.fare_snapshots select snap.*;

  perform public.log_trip_event(tid, 'accepted', jsonb_build_object('offer_id', o.id, 'pickup_distance_m', o.pickup_distance_m));
  return jsonb_build_object('accepted', true, 'trip_id', tid);
end $$;

-- ---------------------------------------------------------------------------
-- Trip lifecycle
-- ---------------------------------------------------------------------------
create or replace function public.lock_trip_for_driver(p_trip_id uuid)
returns public.trips language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or t.driver_id <> uid then raise exception 'Trip not found' using errcode = 'P0002'; end if;
  return t;
end $$;

create or replace function public.driver_mark_arrived(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips := public.lock_trip_for_driver(p_trip_id);
begin
  if t.status <> 'accepted' then raise exception 'Trip is % — cannot mark arrival', t.status; end if;
  update public.trips set status = 'arrived', arrived_at = now() where id = t.id;
  perform public.log_trip_event(t.id, 'arrived');
  return public.get_trip_view(t.id);
end $$;

create or replace function public.driver_start_trip(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.trips := public.lock_trip_for_driver(p_trip_id);
  s public.fare_snapshots;
  waited bigint;
  wfee bigint;
begin
  if t.status not in ('accepted', 'arrived') then raise exception 'Trip is % — cannot start', t.status; end if;
  select * into s from public.fare_snapshots where trip_id = t.id;
  waited := round(extract(epoch from (now() - coalesce(t.arrived_at, now()))) * 1000)::bigint;
  wfee := public.waiting_fee_kobo(waited, s.free_waiting_seconds, s.waiting_rate_per_minute_kobo);
  update public.trips set
    status = 'in_progress', arrived_at = coalesce(arrived_at, now()), started_at = now(),
    waiting_ms = waited, waiting_fee_kobo = wfee, meter_state = 'idle', meter_updated_at = now(),
    current_fare_kobo = s.base_fare_kobo + s.booking_fee_kobo + wfee
  where id = t.id;
  perform public.log_trip_event(t.id, 'started', jsonb_build_object('waiting_ms', waited, 'rate_per_minute_kobo', s.rate_per_minute_kobo));
  return public.get_trip_view(t.id);
end $$;

-- Build an accumulator from the trip's stored running meter.
create or replace function public.trip_meter_acc(t public.trips)
returns public.meter_acc language sql immutable as $$
  select row(t.active_ms, t.stationary_ms, t.stationary_run_ms, t.distance_m::double precision,
             case when t.last_point_at is null then 'idle'::public.meter_state else t.meter_state end,
             t.last_lat, t.last_lng, t.last_point_at, t.accepted_points, t.rejected_points,
             t.speed_mismatches, t.flag_reasons, null, null, null)::public.meter_acc;
$$;

-- Ingest a batch of GPS fixes from the driver's phone. Points are JSON
-- objects {lat, lng, t (epoch ms), speed?, accuracy?, heading?}.
create or replace function public.ingest_trip_locations(p_trip_id uuid, p_points jsonb, p_source text default 'device')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.trips := public.lock_trip_for_driver(p_trip_id);
  s public.fare_snapshots;
  m public.meter_acc;
  pt jsonb;
  ts timestamptz;
  inserted_id bigint;
  dupes integer := 0;
  was_flagged boolean;
  last_valid jsonb;
begin
  if t.status <> 'in_progress' then raise exception 'Trip is not in progress' using hint = 'trip_not_in_progress'; end if;
  if jsonb_typeof(p_points) <> 'array' or jsonb_array_length(p_points) > 300 then
    raise exception 'Send between 1 and 300 points per batch';
  end if;
  if p_source not in ('device', 'simulator') then raise exception 'Invalid source'; end if;
  if p_source = 'simulator' and not public.simulation_enabled() then
    raise exception 'GPS simulation is disabled on this server' using errcode = '42501';
  end if;
  perform public.check_rate_limit('ingest_trip_locations', 120, 60);

  select * into s from public.fare_snapshots where trip_id = t.id;
  m := public.trip_meter_acc(t);
  was_flagged := t.is_flagged;

  for pt in select value from jsonb_array_elements(p_points) order by (value ->> 't')::bigint loop
    ts := to_timestamp(((pt ->> 't')::bigint) / 1000.0);
    if (pt ->> 'lat') is null or (pt ->> 'lng') is null or (pt ->> 't') is null then continue; end if;
    if ts < t.started_at - interval '5 seconds' then
      insert into public.trip_locations (trip_id, recorded_at, lat, lng, speed_mps, accuracy_m, heading, is_valid, rejection_reason, source)
      values (t.id, ts, (pt ->> 'lat')::float8, (pt ->> 'lng')::float8, (pt ->> 'speed')::float8, (pt ->> 'accuracy')::float8,
              (pt ->> 'heading')::float8, false, 'before_trip_start', p_source)
      on conflict (trip_id, recorded_at) do nothing;
      continue;
    end if;
    m := public.meter_step(m, s, (pt ->> 'lat')::float8, (pt ->> 'lng')::float8, ts,
                           (pt ->> 'speed')::float8, (pt ->> 'accuracy')::float8, now());
    insert into public.trip_locations (trip_id, recorded_at, lat, lng, speed_mps, accuracy_m, heading, is_valid, is_moving, rejection_reason, source)
    values (t.id, ts, (pt ->> 'lat')::float8, (pt ->> 'lng')::float8, (pt ->> 'speed')::float8, (pt ->> 'accuracy')::float8,
            (pt ->> 'heading')::float8, m.step_accepted, m.step_moving, m.step_rejection, p_source)
    on conflict (trip_id, recorded_at) do nothing
    returning id into inserted_id;
    if inserted_id is null then
      dupes := dupes + 1; -- duplicate delivery of the same fix: ignored
    elsif m.step_accepted then
      last_valid := pt;
    end if;
    inserted_id := null;
  end loop;

  update public.trips set
    active_ms = m.active_ms, stationary_ms = m.stationary_ms, stationary_run_ms = m.stationary_run_ms,
    distance_m = round(m.distance_m::numeric, 2), meter_state = m.state,
    last_lat = m.last_lat, last_lng = m.last_lng, last_point_at = m.last_t, meter_updated_at = now(),
    accepted_points = m.accepted, rejected_points = m.rejected, speed_mismatches = m.speed_mismatches,
    flag_reasons = m.flags, is_flagged = cardinality(m.flags) > 0 and m.flags <> array['gps_gap'],
    current_fare_kobo = s.base_fare_kobo + s.booking_fee_kobo + coalesce(t.waiting_fee_kobo, 0)
                        + public.metered_fare_kobo(m.active_ms, s.rate_per_minute_kobo)
  where id = t.id
  returning * into t;

  if last_valid is not null then
    perform public.upsert_driver_location(t.driver_id, (last_valid ->> 'lat')::float8, (last_valid ->> 'lng')::float8,
      (last_valid ->> 'heading')::float8, (last_valid ->> 'speed')::float8, (last_valid ->> 'accuracy')::float8);
  end if;

  if t.is_flagged and not was_flagged then
    perform public.log_trip_event(t.id, 'flagged', jsonb_build_object('reasons', t.flag_reasons));
    perform public.notify_admins('suspicious_trip', 'Suspicious trip activity',
      'Trip ' || left(t.id::text, 8) || ' flagged: ' || array_to_string(t.flag_reasons, ', '), jsonb_build_object('trip_id', t.id));
  end if;

  return jsonb_build_object(
    'trip_id', t.id, 'meter_state', t.meter_state, 'active_ms', t.active_ms, 'stationary_ms', t.stationary_ms,
    'stationary_run_ms', t.stationary_run_ms, 'distance_m', t.distance_m, 'current_fare_kobo', t.current_fare_kobo,
    'accepted_points', t.accepted_points, 'rejected_points', t.rejected_points, 'duplicates', dupes,
    'is_flagged', t.is_flagged, 'flag_reasons', t.flag_reasons, 'meter_updated_at', t.meter_updated_at);
end $$;

-- Authoritative full recompute from every stored fix (used at trip end).
create or replace function public.recompute_trip_meter(p_trip_id uuid)
returns public.meter_acc language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.fare_snapshots;
  m public.meter_acc := public.new_meter();
  loc record;
begin
  select * into s from public.fare_snapshots where trip_id = p_trip_id;
  for loc in
    select id, lat, lng, recorded_at, speed_mps, accuracy_m, received_at, rejection_reason
    from public.trip_locations where trip_id = p_trip_id order by recorded_at
  loop
    if loc.rejection_reason = 'before_trip_start' then continue; end if;
    m := public.meter_step(m, s, loc.lat, loc.lng, loc.recorded_at, loc.speed_mps, loc.accuracy_m, loc.received_at);
    update public.trip_locations set is_valid = m.step_accepted, is_moving = m.step_moving, rejection_reason = m.step_rejection
     where id = loc.id and (is_valid is distinct from m.step_accepted or is_moving is distinct from m.step_moving);
  end loop;
  return m;
end $$;

create or replace function public.driver_end_trip(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.trips := public.lock_trip_for_driver(p_trip_id);
  s public.fare_snapshots;
  m public.meter_acc;
  b jsonb;
  mode text := coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated');
begin
  if t.status <> 'in_progress' then raise exception 'Trip is not in progress'; end if;
  select * into s from public.fare_snapshots where trip_id = t.id;
  m := public.recompute_trip_meter(t.id);
  b := public.compute_fare_breakdown(m.active_ms, t.waiting_ms, s);

  update public.trips set
    status = case when (b ->> 'total_kobo')::bigint > 0 then 'awaiting_payment'::public.trip_status else 'completed'::public.trip_status end,
    ended_at = now(),
    completed_at = case when (b ->> 'total_kobo')::bigint > 0 then null else now() end,
    meter_state = 'idle',
    active_ms = m.active_ms, stationary_ms = m.stationary_ms, distance_m = round(m.distance_m::numeric, 2),
    accepted_points = m.accepted, rejected_points = m.rejected, speed_mismatches = m.speed_mismatches,
    flag_reasons = m.flags, is_flagged = cardinality(m.flags) > 0 and m.flags <> array['gps_gap'],
    base_fare_kobo = (b ->> 'base_fare_kobo')::bigint,
    metered_fare_kobo = (b ->> 'metered_fare_kobo')::bigint,
    waiting_fee_kobo = (b ->> 'waiting_fee_kobo')::bigint,
    booking_fee_kobo = (b ->> 'booking_fee_kobo')::bigint,
    minimum_fare_applied = (b ->> 'minimum_fare_applied')::boolean,
    total_fare_kobo = (b ->> 'total_kobo')::bigint,
    current_fare_kobo = (b ->> 'total_kobo')::bigint,
    commission_kobo = (b ->> 'commission_kobo')::bigint,
    driver_earning_kobo = (b ->> 'driver_earning_kobo')::bigint
  where id = t.id;

  if (b ->> 'total_kobo')::bigint > 0 then
    insert into public.payments (trip_id, passenger_id, amount_kobo, provider, reference)
    values (t.id, t.passenger_id, (b ->> 'total_kobo')::bigint,
            case when mode = 'paystack' then 'paystack' else 'simulated' end,
            'WAKA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)));
  end if;
  perform public.log_trip_event(t.id, 'ended', b);
  return public.get_trip_view(t.id);
end $$;

create or replace function public.cancel_trip(p_trip_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
  s public.fare_snapshots;
  fee bigint := 0;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or (uid <> t.passenger_id and uid <> t.driver_id) then raise exception 'Trip not found'; end if;
  if t.status not in ('accepted', 'arrived') then
    raise exception 'A trip that has started cannot be cancelled. The driver should end the trip instead.';
  end if;
  select * into s from public.fare_snapshots where trip_id = t.id;
  -- Passenger cancelling after the driver has arrived pays the cancellation fee.
  if uid = t.passenger_id and t.status = 'arrived' and s.cancellation_fee_kobo > 0 then
    fee := s.cancellation_fee_kobo;
  end if;
  update public.trips set status = 'cancelled', cancelled_at = now(), cancelled_by = uid,
    cancel_reason = coalesce(nullif(trim(p_reason), ''), case when uid = t.passenger_id then 'Cancelled by passenger' else 'Cancelled by driver' end),
    cancellation_fee_kobo = fee
  where id = t.id;
  update public.ride_requests set status = 'cancelled', cancel_reason = 'Trip cancelled' where id = t.ride_request_id;
  if fee > 0 then
    insert into public.payments (trip_id, passenger_id, purpose, amount_kobo, provider, reference)
    values (t.id, t.passenger_id, 'cancellation_fee', fee,
            case when coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated') = 'paystack' then 'paystack' else 'simulated' end,
            'WAKC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)));
  end if;
  perform public.log_trip_event(t.id, 'cancelled', jsonb_build_object('by', case when uid = t.passenger_id then 'passenger' else 'driver' end, 'fee_kobo', fee));
  return public.get_trip_view(t.id);
end $$;

-- Everything a participant (or admin) needs to render a trip.
create or replace function public.get_trip_view(p_trip_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  t public.trips;
  is_participant boolean;
begin
  select * into t from public.trips where id = p_trip_id;
  if t.id is null then raise exception 'Trip not found' using errcode = 'P0002'; end if;
  is_participant := uid in (t.passenger_id, t.driver_id);
  if not is_participant and not public.is_admin(uid) then raise exception 'Trip not found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'trip', to_jsonb(t),
    'role', case when uid = t.passenger_id then 'passenger' when uid = t.driver_id then 'driver' else 'admin' end,
    'snapshot', (select to_jsonb(s) from public.fare_snapshots s where s.trip_id = t.id),
    'breakdown', case when t.total_fare_kobo is not null then
        public.compute_fare_breakdown(t.active_ms, t.waiting_ms, (select s from public.fare_snapshots s where s.trip_id = t.id)) end,
    'driver', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url,
                 'phone', case when t.status in ('accepted', 'arrived', 'in_progress') or not is_participant then p.phone end,
                 'rating', d.rating_avg, 'rating_count', d.rating_count)
               from public.profiles p join public.driver_profiles d on d.user_id = p.id where p.id = t.driver_id),
    'vehicle', (select jsonb_build_object('make', v.make, 'model', v.model, 'color', v.color, 'plate_number', v.plate_number,
                 'category', v.category, 'year', v.year, 'photo_path', v.photo_path) from public.vehicles v where v.id = t.vehicle_id),
    'passenger', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url,
                 'phone', case when t.status in ('accepted', 'arrived', 'in_progress') or not is_participant then p.phone end,
                 'rating', pp.rating_avg)
               from public.profiles p left join public.passenger_profiles pp on pp.user_id = p.id where p.id = t.passenger_id),
    'driver_location', case when t.status in ('accepted', 'arrived', 'in_progress') or not is_participant then
        (select jsonb_build_object('lat', l.lat, 'lng', l.lng, 'heading', l.heading, 'updated_at', l.updated_at)
           from public.driver_locations l where l.driver_id = t.driver_id) end,
    'payment', (select to_jsonb(x) - 'provider_response' - 'access_code' from public.payments x where x.trip_id = t.id order by x.created_at desc limit 1),
    'my_rating', (select to_jsonb(r) from public.ratings r where r.trip_id = t.id and r.rater_id = uid),
    'server_time', now());
end $$;

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
-- Returns the payment to collect for a trip, creating a fresh attempt when the
-- previous one failed (provider references cannot be reused).
create or replace function public.prepare_trip_payment(p_trip_id uuid, p_payment_method_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
  pay public.payments;
  mode text := coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated');
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or t.passenger_id <> uid then raise exception 'Trip not found'; end if;
  if p_payment_method_id is not null and not exists (select 1 from public.payment_methods where id = p_payment_method_id and user_id = uid) then
    raise exception 'Payment method not found';
  end if;
  select * into pay from public.payments where trip_id = t.id and status in ('pending', 'success') order by created_at desc limit 1;
  if pay.id is not null and pay.status = 'success' then
    return to_jsonb(pay) - 'provider_response';
  end if;
  if pay.id is null then
    if not exists (select 1 from public.payments where trip_id = t.id) then
      raise exception 'Nothing to pay for this trip';
    end if;
    insert into public.payments (trip_id, passenger_id, purpose, amount_kobo, provider, reference, payment_method_id)
    select t.id, t.passenger_id, x.purpose, x.amount_kobo, case when mode = 'paystack' then 'paystack' else 'simulated' end,
           'WAKA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)), p_payment_method_id
    from public.payments x where x.trip_id = t.id order by x.created_at desc limit 1
    returning * into pay;
  elsif p_payment_method_id is not null then
    update public.payments set payment_method_id = p_payment_method_id where id = pay.id returning * into pay;
  end if;
  return to_jsonb(pay) - 'provider_response';
end $$;

-- Idempotent settlement. Only callable by trusted server code (webhooks,
-- verification) and the guarded simulator below — never by clients.
create or replace function public.finalize_payment(
  p_reference text, p_success boolean, p_amount_kobo bigint default null,
  p_provider_payload jsonb default null, p_failure_reason text default null, p_channel text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pay public.payments;
  t public.trips;
  s public.fare_snapshots;
  commission bigint;
  net bigint;
begin
  select * into pay from public.payments where reference = p_reference for update;
  if pay.id is null then raise exception 'Unknown payment reference'; end if;
  if pay.status in ('success', 'refunded') then
    return jsonb_build_object('status', pay.status, 'already_processed', true, 'payment_id', pay.id);
  end if;

  if not p_success then
    update public.payments set status = 'failed', failure_reason = coalesce(p_failure_reason, 'Payment declined'),
      provider_response = p_provider_payload, channel = coalesce(p_channel, channel) where id = pay.id;
    perform public.notify_user(pay.passenger_id, 'payment_failed', 'Payment unsuccessful',
      'Your payment of ₦' || to_char(pay.amount_kobo / 100.0, 'FM999,999,990.00') || ' did not go through. Please try again.',
      jsonb_build_object('trip_id', pay.trip_id));
    perform public.notify_admins('payment_failed', 'Failed payment', 'Payment ' || pay.reference || ' failed: ' || coalesce(p_failure_reason, 'declined'),
      jsonb_build_object('payment_id', pay.id, 'trip_id', pay.trip_id));
    return jsonb_build_object('status', 'failed', 'payment_id', pay.id);
  end if;

  if p_amount_kobo is not null and p_amount_kobo <> pay.amount_kobo then
    update public.payments set status = 'failed', failure_reason = 'Amount mismatch: received ' || p_amount_kobo || ' kobo',
      provider_response = p_provider_payload where id = pay.id;
    perform public.notify_admins('payment_failed', 'Payment amount mismatch',
      'Payment ' || pay.reference || ' reported ' || p_amount_kobo || ' kobo, expected ' || pay.amount_kobo, jsonb_build_object('payment_id', pay.id));
    return jsonb_build_object('status', 'failed', 'reason', 'amount_mismatch', 'payment_id', pay.id);
  end if;

  update public.payments set status = 'success', paid_at = now(), provider_response = p_provider_payload,
    channel = coalesce(p_channel, channel), failure_reason = null where id = pay.id;
  -- Any other pending attempts for the same purpose are now void.
  update public.payments set status = 'abandoned' where trip_id = pay.trip_id and purpose = pay.purpose and status = 'pending' and id <> pay.id;

  select * into t from public.trips where id = pay.trip_id for update;
  select * into s from public.fare_snapshots where trip_id = t.id;

  if pay.purpose = 'trip_fare' then
    commission := t.commission_kobo;
    net := t.driver_earning_kobo;
    update public.trips set status = 'completed', completed_at = now() where id = t.id;
  else
    commission := public.div_round_half_up(pay.amount_kobo * s.commission_bps, 10000);
    net := pay.amount_kobo - commission;
  end if;

  insert into public.driver_earnings (driver_id, trip_id, payment_id, gross_kobo, commission_kobo, net_kobo)
  values (t.driver_id, t.id, pay.id, pay.amount_kobo, commission, net);
  insert into public.platform_commissions (trip_id, payment_id, amount_kobo, commission_bps)
  values (t.id, pay.id, commission, s.commission_bps);
  insert into public.transactions (user_id, trip_id, payment_id, type, direction, amount_kobo, description) values
    (t.passenger_id, t.id, pay.id, case when pay.purpose = 'trip_fare' then 'trip_payment' else 'cancellation_fee' end::public.transaction_type,
       'debit', pay.amount_kobo, case when pay.purpose = 'trip_fare' then 'Trip to ' || t.dropoff_address else 'Cancellation fee' end),
    (t.driver_id, t.id, pay.id, 'driver_earning', 'credit', net, 'Earnings for trip ' || left(t.id::text, 8)),
    (null, t.id, pay.id, 'commission', 'credit', commission, 'Platform commission (' || (s.commission_bps / 100.0)::text || '%)');

  perform public.notify_user(t.passenger_id, 'payment_success', 'Payment successful',
    'Paid ₦' || to_char(pay.amount_kobo / 100.0, 'FM999,999,990.00') || '. Thanks for riding with WAKA!', jsonb_build_object('trip_id', t.id));
  perform public.notify_user(t.driver_id, 'earnings_update', 'Earnings updated',
    'You earned ₦' || to_char(net / 100.0, 'FM999,999,990.00') || ' for this trip.', jsonb_build_object('trip_id', t.id));
  perform public.log_trip_event(t.id, 'payment_success', jsonb_build_object('payment_id', pay.id, 'amount_kobo', pay.amount_kobo));
  return jsonb_build_object('status', 'success', 'payment_id', pay.id, 'trip_id', t.id);
end $$;

-- Demo-only: settle a simulated payment. Refused unless the server is in
-- simulated payments mode, so it can never fake a Paystack payment.
create or replace function public.simulate_payment(p_payment_id uuid, p_succeed boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  pay public.payments;
begin
  select * into pay from public.payments where id = p_payment_id;
  if pay.id is null or pay.passenger_id <> uid then raise exception 'Payment not found'; end if;
  if coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated') <> 'simulated' or pay.provider <> 'simulated' then
    raise exception 'Simulated payments are disabled. Use Paystack checkout.' using errcode = '42501';
  end if;
  if pay.status <> 'pending' then raise exception 'This payment is already %', pay.status; end if;
  return public.finalize_payment(pay.reference, p_succeed, pay.amount_kobo,
    jsonb_build_object('simulated', true, 'at', now()), case when p_succeed then null else 'Simulated decline' end, 'simulated');
end $$;

-- Store a reusable card authorisation after a successful Paystack charge. Service only.
create or replace function public.save_payment_authorization(
  p_user uuid, p_email text, p_authorization_code text, p_signature text,
  p_brand text, p_last4 text, p_exp_month text, p_exp_year text, p_bank text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare pm uuid;
begin
  insert into public.payment_methods (user_id, provider, brand, last4, exp_month, exp_year, bank, signature, is_default)
  values (p_user, 'paystack', p_brand, p_last4, p_exp_month, p_exp_year, p_bank, p_signature,
          not exists (select 1 from public.payment_methods where user_id = p_user))
  on conflict (user_id, provider, signature) do update set exp_month = excluded.exp_month, exp_year = excluded.exp_year
  returning id into pm;
  insert into public.payment_method_secrets (payment_method_id, authorization_code, customer_email)
  values (pm, p_authorization_code, p_email)
  on conflict (payment_method_id) do update set authorization_code = excluded.authorization_code;
  return pm;
end $$;

create or replace function public.set_default_payment_method(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if not exists (select 1 from public.payment_methods where id = p_id and user_id = uid) then raise exception 'Not found'; end if;
  update public.payment_methods set is_default = (id = p_id) where user_id = uid;
end $$;

-- ---------------------------------------------------------------------------
-- Earnings and withdrawals
-- ---------------------------------------------------------------------------
create or replace function public.driver_wallet(uid uuid default auth.uid())
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  earned bigint;
  withdrawn_or_pending bigint;
begin
  if uid <> auth.uid() and not public.is_admin() then raise exception 'Not authorised'; end if;
  select coalesce(sum(net_kobo), 0) into earned from public.driver_earnings where driver_id = uid;
  select coalesce(sum(amount_kobo), 0) into withdrawn_or_pending from public.withdrawal_requests
   where driver_id = uid and status in ('pending', 'approved', 'paid');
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
    'available_kobo', earned - withdrawn_or_pending,
    'pending_payout_kobo', (select coalesce(sum(amount_kobo), 0) from public.withdrawal_requests where driver_id = uid and status in ('pending', 'approved')),
    'paid_out_kobo', (select coalesce(sum(amount_kobo), 0) from public.withdrawal_requests where driver_id = uid and status = 'paid'),
    'daily', (select coalesce(jsonb_agg(x order by x.day), '[]') from (
                select (date_trunc('day', e.created_at at time zone 'Africa/Lagos'))::date as day, sum(e.net_kobo) as net, count(*) as trips
                from public.driver_earnings e where e.driver_id = uid and e.created_at > now() - interval '7 days' group by 1) x)
  );
end $$;

create or replace function public.request_withdrawal(p_amount_kobo bigint, p_bank_name text, p_account_number text, p_account_name text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  available bigint;
  wid uuid;
begin
  if not exists (select 1 from public.driver_profiles where user_id = uid and status in ('approved', 'suspended')) then
    raise exception 'Only registered drivers can withdraw';
  end if;
  perform 1 from public.driver_profiles where user_id = uid for update; -- serialise concurrent requests
  perform public.check_rate_limit('request_withdrawal', 5, 3600);
  if p_amount_kobo < 100000 then raise exception 'The minimum withdrawal is ₦1,000'; end if;
  available := (public.driver_wallet(uid) ->> 'available_kobo')::bigint;
  if p_amount_kobo > available then
    raise exception 'Insufficient balance. Available: ₦%', to_char(available / 100.0, 'FM999,999,990.00');
  end if;
  insert into public.withdrawal_requests (driver_id, amount_kobo, bank_name, account_number, account_name)
  values (uid, p_amount_kobo, trim(p_bank_name), trim(p_account_number), trim(p_account_name)) returning id into wid;
  perform public.notify_admins('withdrawal_request', 'New withdrawal request',
    (select full_name from public.profiles where id = uid) || ' requested ₦' || to_char(p_amount_kobo / 100.0, 'FM999,999,990.00'),
    jsonb_build_object('withdrawal_id', wid));
  return wid;
end $$;

-- ---------------------------------------------------------------------------
-- Ratings and support
-- ---------------------------------------------------------------------------
create or replace function public.submit_rating(p_trip_id uuid, p_score integer, p_comment text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  t public.trips;
  ratee uuid;
  role public.app_role;
begin
  select * into t from public.trips where id = p_trip_id;
  if t.id is null or uid not in (t.passenger_id, t.driver_id) then raise exception 'Trip not found'; end if;
  if t.status <> 'completed' then raise exception 'You can rate a trip once it is completed'; end if;
  if uid = t.passenger_id then ratee := t.driver_id; role := 'passenger'; else ratee := t.passenger_id; role := 'driver'; end if;
  insert into public.ratings (trip_id, rater_id, ratee_id, rater_role, score, comment)
  values (t.id, uid, ratee, role, p_score, nullif(trim(p_comment), ''));
  if role = 'passenger' then
    update public.driver_profiles d set
      rating_avg = (select round(avg(score)::numeric, 2) from public.ratings where ratee_id = ratee and rater_role = 'passenger'),
      rating_count = (select count(*) from public.ratings where ratee_id = ratee and rater_role = 'passenger')
    where d.user_id = ratee;
  else
    update public.passenger_profiles pp set
      rating_avg = (select round(avg(score)::numeric, 2) from public.ratings where ratee_id = ratee and rater_role = 'driver'),
      rating_count = (select count(*) from public.ratings where ratee_id = ratee and rater_role = 'driver')
    where pp.user_id = ratee;
  end if;
exception when unique_violation then
  raise exception 'You have already rated this trip';
end $$;

create or replace function public.create_support_ticket(p_category text, p_subject text, p_message text, p_trip_id uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  tid uuid;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  perform public.check_rate_limit('create_support_ticket', 10, 3600);
  if p_trip_id is not null and not exists (select 1 from public.trips where id = p_trip_id and uid in (passenger_id, driver_id)) then
    raise exception 'Trip not found';
  end if;
  insert into public.support_tickets (user_id, trip_id, category, subject, message, priority)
  values (uid, p_trip_id, coalesce(p_category, 'general'), trim(p_subject), trim(p_message),
          case when p_category = 'safety' then 'urgent' else 'normal' end)
  returning id into tid;
  if p_category = 'safety' then
    perform public.notify_admins('safety_ticket', 'URGENT safety report', trim(p_subject), jsonb_build_object('ticket_id', tid));
  end if;
  return tid;
end $$;

create or replace function public.raise_dispute(p_trip_id uuid, p_reason text, p_description text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  tk uuid;
  did uuid;
begin
  if not exists (select 1 from public.trips where id = p_trip_id and uid in (passenger_id, driver_id)) then
    raise exception 'Trip not found';
  end if;
  tk := public.create_support_ticket('trip', 'Dispute: ' || left(p_reason, 120), coalesce(p_description, p_reason), p_trip_id);
  insert into public.disputes (trip_id, raised_by, ticket_id, reason, description)
  values (p_trip_id, uid, tk, p_reason, p_description) returning id into did;
  perform public.notify_admins('dispute', 'New dispute', p_reason, jsonb_build_object('dispute_id', did, 'trip_id', p_trip_id));
  return did;
exception when unique_violation then
  raise exception 'You already have an open dispute for this trip';
end $$;

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids));
$$;

-- ---------------------------------------------------------------------------
-- Trip status notifications
-- ---------------------------------------------------------------------------
create or replace function public.on_trip_status_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  dname text := (select split_part(full_name, ' ', 1) from public.profiles where id = new.driver_id);
  data jsonb := jsonb_build_object('trip_id', new.id);
begin
  if tg_op = 'INSERT' then
    perform public.notify_user(new.passenger_id, 'driver_accepted', 'Driver found',
      coalesce(dname, 'Your driver') || ' accepted your ride and is on the way.', data);
    perform public.notify_user(new.driver_id, 'new_trip', 'New trip', 'Head to ' || new.pickup_address || ' to pick up your passenger.', data);
    return new;
  end if;
  if new.status = old.status then return new; end if;
  case new.status
    when 'arrived' then
      perform public.notify_user(new.passenger_id, 'driver_arrived', 'Your driver has arrived', coalesce(dname, 'Your driver') || ' is waiting at the pickup point.', data);
    when 'in_progress' then
      perform public.notify_user(new.passenger_id, 'trip_started', 'Trip started', 'Your fare meter is running. Enjoy the ride!', data);
    when 'awaiting_payment' then
      perform public.notify_user(new.passenger_id, 'trip_completed', 'You have arrived',
        'Trip fare: ₦' || to_char(new.total_fare_kobo / 100.0, 'FM999,999,990.00') || '. Tap to pay.', data);
    when 'completed' then
      perform public.notify_user(new.driver_id, 'trip_completed', 'Trip completed', 'Payment received for your trip to ' || new.dropoff_address || '.', data);
    when 'cancelled' then
      if new.cancelled_by = new.passenger_id then
        perform public.notify_user(new.driver_id, 'ride_cancelled', 'Ride cancelled', 'The passenger cancelled this ride.', data);
      else
        perform public.notify_user(new.passenger_id, 'ride_cancelled', 'Ride cancelled', 'Your driver cancelled. Please request another ride.', data);
      end if;
    else null;
  end case;
  return new;
end $$;

create trigger trips_status_notify after insert or update of status on public.trips
for each row execute function public.on_trip_status_change();

-- ---------------------------------------------------------------------------
-- Developer simulation (guarded by app_settings.simulation_enabled and
-- restricted to demo accounts). Lets one tester play both sides.
-- ---------------------------------------------------------------------------
create or replace function public.assert_simulation()
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if not public.simulation_enabled() then
    raise exception 'Simulation mode is disabled on this server' using errcode = '42501';
  end if;
  return uid;
end $$;

-- Move the online demo drivers to random spots around a point (1–3 km).
create or replace function public.dev_place_demo_drivers(p_lat double precision, p_lng double precision)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_simulation();
  d record;
  n integer := 0;
  bearing double precision;
  dist double precision;
begin
  for d in
    select dp.user_id from public.driver_profiles dp join public.profiles p on p.id = dp.user_id
    where p.is_demo and dp.status = 'approved' and dp.user_id <> uid
      and not exists (select 1 from public.trips t where t.driver_id = dp.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
  loop
    bearing := radians(random() * 360);
    dist := 600 + random() * 2400;
    perform public.upsert_driver_location(d.user_id,
      p_lat + (dist * cos(bearing)) / 111320.0,
      p_lng + (dist * sin(bearing)) / (111320.0 * cos(radians(p_lat))), degrees(bearing), 0, 8);
    update public.driver_profiles set is_online = true, online_since = coalesce(online_since, now()) where user_id = d.user_id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Run driver actions on behalf of a demo driver.
create or replace function public.dev_driver_act(p_driver_id uuid, p_action text, p_target uuid, p_points jsonb default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_simulation();
  claims text := current_setting('request.jwt.claims', true);
  claim_sub text := current_setting('request.jwt.claim.sub', true);
  result jsonb;
begin
  if p_action not in ('accept', 'decline', 'arrive', 'start', 'ingest', 'end') then
    raise exception 'Unknown action %', p_action;
  end if;
  if not exists (select 1 from public.profiles where id = p_driver_id and is_demo) then
    raise exception 'Only demo drivers can be simulated';
  end if;
  -- Ensure the caller is a participant of what they are simulating.
  if p_action in ('arrive', 'start', 'ingest', 'end') and not exists (
      select 1 from public.trips where id = p_target and driver_id = p_driver_id and passenger_id = uid) and not public.is_admin(uid) then
    raise exception 'You can only simulate the driver of your own trip';
  end if;
  if p_action in ('accept', 'decline') and not exists (
      select 1 from public.ride_offers o join public.ride_requests r on r.id = o.ride_request_id
      where o.id = p_target and o.driver_id = p_driver_id and r.passenger_id = uid) and not public.is_admin(uid) then
    raise exception 'You can only simulate offers for your own ride requests';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_driver_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_driver_id::text, true);
  result := case p_action
    when 'accept' then public.respond_to_offer(p_target, true)
    when 'decline' then public.respond_to_offer(p_target, false)
    when 'arrive' then public.driver_mark_arrived(p_target)
    when 'start' then public.driver_start_trip(p_target)
    when 'ingest' then public.ingest_trip_locations(p_target, p_points, 'simulator')
    when 'end' then public.driver_end_trip(p_target)
  end;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);
  return result;
end $$;

-- Pending offers to demo drivers for the caller's own request.
create or replace function public.dev_pending_offers(p_request_id uuid)
returns table (offer_id uuid, driver_id uuid, driver_name text, expires_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_simulation();
begin
  return query
  select o.id, o.driver_id, p.full_name, o.expires_at
  from public.ride_offers o
  join public.ride_requests r on r.id = o.ride_request_id
  join public.profiles p on p.id = o.driver_id and p.is_demo
  where r.id = p_request_id and r.passenger_id = uid and o.status = 'pending' and o.expires_at > now();
end $$;

-- ===== 20261201000004_admin_functions.sql =====
-- WAKA — administrator RPCs. Every one checks the admin role and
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
  perform public.notify_user(t.passenger_id, 'ride_cancelled', 'Ride cancelled by WAKA support', p_reason, jsonb_build_object('trip_id', t.id));
  perform public.notify_user(t.driver_id, 'ride_cancelled', 'Ride cancelled by WAKA support', p_reason, jsonb_build_object('trip_id', t.id));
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

-- ===== 20261201000005_security.sql =====
-- WAKA — Row Level Security, privileges, storage, realtime.
-- Principle: clients READ through RLS and WRITE only through RPCs, except a
-- handful of harmless self-service tables (saved places, notifications read
-- state, payment method removal).

-- ---------------------------------------------------------------------------
-- Function privileges: nothing is executable unless granted below.
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public;
revoke execute on all functions in schema public from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
grant execute on all functions in schema public to service_role;

grant execute on function
  public.is_admin(uuid), public.has_admin_role(public.admin_role[], uuid), public.is_approved_driver(uuid),
  public.simulation_enabled(), public.haversine_m(double precision, double precision, double precision, double precision),
  public.metered_fare_kobo(bigint, bigint), public.div_round_half_up(bigint, bigint),
  -- account & modes
  public.get_my_context(), public.update_my_profile(text, text, text), public.register_push_token(text),
  public.complete_onboarding(text, text, text), public.set_active_mode(public.app_role),
  -- drivers
  public.save_driver_application(jsonb), public.add_driver_document(public.document_type, text, date),
  public.driver_application_checklist(uuid), public.submit_driver_application(),
  public.driver_set_online(boolean, double precision, double precision),
  public.update_driver_location(double precision, double precision, double precision, double precision, double precision),
  public.get_my_offers(), public.respond_to_offer(uuid, boolean),
  public.driver_mark_arrived(uuid), public.driver_start_trip(uuid), public.driver_end_trip(uuid),
  public.ingest_trip_locations(uuid, jsonb, text), public.driver_wallet(uuid),
  public.request_withdrawal(bigint, text, text, text),
  -- passengers
  public.nearby_drivers(double precision, double precision, numeric, public.vehicle_category),
  public.estimate_ride(double precision, double precision, double precision, double precision, integer, integer),
  public.request_ride(double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid, public.vehicle_category),
  public.get_ride_request_status(uuid), public.cancel_ride_request(uuid, text),
  public.cancel_trip(uuid, text), public.get_trip_view(uuid),
  public.prepare_trip_payment(uuid, uuid), public.simulate_payment(uuid, boolean), public.set_default_payment_method(uuid),
  public.submit_rating(uuid, integer, text), public.create_support_ticket(text, text, text, uuid),
  public.raise_dispute(uuid, text, text), public.mark_notifications_read(uuid[]),
  -- developer simulation (each checks app_settings.simulation_enabled)
  public.dev_place_demo_drivers(double precision, double precision), public.dev_driver_act(uuid, text, uuid, jsonb),
  public.dev_pending_offers(uuid),
  -- admin (each checks the admin role)
  public.admin_review_driver(uuid, text, text), public.admin_review_document(uuid, public.document_status, text),
  public.admin_set_account_status(uuid, public.account_status, text), public.admin_publish_fare_configuration(jsonb, uuid),
  public.admin_process_withdrawal(uuid, text, text, text),
  public.admin_update_ticket(uuid, public.ticket_status, text, text, boolean),
  public.admin_decide_dispute(uuid, public.dispute_status, text, bigint), public.admin_review_trip_flag(uuid, text, boolean),
  public.admin_cancel_trip(uuid, text), public.admin_update_setting(text, jsonb),
  public.admin_upsert_service_area(uuid, text, text, double precision, double precision, numeric, boolean),
  public.admin_set_admin_role(uuid, public.admin_role), public.admin_find_user_by_email(text),
  public.admin_dashboard_stats(), public.admin_daily_series(integer)
to authenticated;

-- Explicitly NOT granted to clients: finalize_payment, save_payment_authorization,
-- dispatch_offers, expire_stale_offers, meter_step, recompute_trip_meter,
-- upsert_driver_location, notify_*, log_*, check_rate_limit (service_role only).

-- ---------------------------------------------------------------------------
-- Table privileges: read-only for clients except explicit self-service.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public revoke all on tables from anon;

grant insert, update, delete on public.saved_places to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant delete on public.payment_methods to authenticated;
revoke select on public.payment_method_secrets, public.rate_limits from authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles', 'user_roles', 'admin_users', 'passenger_profiles', 'saved_places', 'driver_profiles',
    'vehicles', 'driver_documents', 'driver_locations', 'service_areas', 'fare_configurations', 'ride_requests', 'ride_offers',
    'trips', 'fare_snapshots', 'trip_locations', 'trip_events', 'payment_methods', 'payment_method_secrets', 'payments',
    'withdrawal_requests', 'transactions', 'driver_earnings', 'platform_commissions', 'notifications', 'ratings',
    'support_tickets', 'disputes', 'audit_logs', 'app_settings', 'rate_limits']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

create or replace function public.is_trip_participant(p_trip uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.trips t where t.id = p_trip and uid in (t.passenger_id, t.driver_id));
$$;
grant execute on function public.is_trip_participant(uuid, uuid) to authenticated;

-- Counterpart details (name, photo, vehicle, phone during an active trip) are
-- exposed only through get_trip_view()/nearby_drivers(), never raw rows.
create policy profiles_self on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy user_roles_self on public.user_roles for select using (user_id = auth.uid() or public.is_admin());
create policy admin_users_admin on public.admin_users for select using (public.is_admin());
create policy passenger_profiles_read on public.passenger_profiles for select using (user_id = auth.uid() or public.is_admin());

create policy saved_places_own on public.saved_places for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy driver_profiles_read on public.driver_profiles for select using (user_id = auth.uid() or public.is_admin());
create policy vehicles_read on public.vehicles for select using (driver_id = auth.uid() or public.is_admin());
-- Private documents: the driver and admins only. Never passengers.
create policy driver_documents_read on public.driver_documents for select using (driver_id = auth.uid() or public.is_admin());

-- Precise driver location: the driver, admins, and the passenger of an active trip.
create policy driver_locations_read on public.driver_locations for select using (
  driver_id = auth.uid() or public.is_admin() or exists (
    select 1 from public.trips t where t.driver_id = driver_locations.driver_id and t.passenger_id = auth.uid()
      and t.status in ('accepted', 'arrived', 'in_progress')));

create policy service_areas_read on public.service_areas for select using (auth.uid() is not null);
create policy fare_configurations_read on public.fare_configurations for select using (is_active or public.is_admin());

-- Helpers are SECURITY DEFINER so the two policies don't recurse into each other.
create or replace function public.was_offered_ride(p_request uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.ride_offers o where o.ride_request_id = p_request and o.driver_id = uid);
$$;
create or replace function public.owns_ride_request(p_request uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.ride_requests r where r.id = p_request and r.passenger_id = uid);
$$;
grant execute on function public.was_offered_ride(uuid, uuid), public.owns_ride_request(uuid, uuid) to authenticated;

create policy ride_requests_read on public.ride_requests for select using (
  passenger_id = auth.uid() or public.is_admin() or public.was_offered_ride(id));
create policy ride_offers_read on public.ride_offers for select using (
  driver_id = auth.uid() or public.is_admin() or public.owns_ride_request(ride_request_id));

create policy trips_read on public.trips for select using (passenger_id = auth.uid() or driver_id = auth.uid() or public.is_admin());
create policy fare_snapshots_read on public.fare_snapshots for select using (public.is_trip_participant(trip_id) or public.is_admin());
create policy trip_locations_read on public.trip_locations for select using (public.is_trip_participant(trip_id) or public.is_admin());
create policy trip_events_read on public.trip_events for select using (public.is_trip_participant(trip_id) or public.is_admin());

create policy payment_methods_own on public.payment_methods for select using (user_id = auth.uid() or public.is_admin());
create policy payment_methods_delete on public.payment_methods for delete using (user_id = auth.uid());
-- payment_method_secrets: RLS on, no policies → inaccessible to clients.

create policy payments_read on public.payments for select using (
  passenger_id = auth.uid() or public.is_admin()
  or exists (select 1 from public.trips t where t.id = payments.trip_id and t.driver_id = auth.uid()));
create policy withdrawals_read on public.withdrawal_requests for select using (driver_id = auth.uid() or public.is_admin());
create policy transactions_read on public.transactions for select using (user_id = auth.uid() or public.is_admin());
create policy driver_earnings_read on public.driver_earnings for select using (driver_id = auth.uid() or public.is_admin());
create policy platform_commissions_read on public.platform_commissions for select using (public.is_admin());

create policy notifications_read on public.notifications for select using (user_id = auth.uid());
create policy notifications_mark_read on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy ratings_read on public.ratings for select using (rater_id = auth.uid() or ratee_id = auth.uid() or public.is_admin());
create policy tickets_read on public.support_tickets for select using (user_id = auth.uid() or public.is_admin());
create policy disputes_read on public.disputes for select using (raised_by = auth.uid() or public.is_admin() or public.is_trip_participant(trip_id));
create policy audit_logs_read on public.audit_logs for select using (public.is_admin());
create policy app_settings_read on public.app_settings for select using (auth.uid() is not null);

-- ---------------------------------------------------------------------------
-- Storage (Supabase only — skipped where the storage schema is absent)
-- ---------------------------------------------------------------------------
do $storage$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
      ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
      ('vehicle-photos', 'vehicle-photos', true, 8388608, array['image/jpeg', 'image/png', 'image/webp']),
      ('driver-documents', 'driver-documents', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
    on conflict (id) do nothing;

    -- Uploads go to "<user id>/<file>" so ownership is checked from the path.
    execute $p$create policy "avatars: public read" on storage.objects for select using (bucket_id = 'avatars')$p$;
    execute $p$create policy "avatars: owner write" on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "avatars: owner update" on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "vehicle photos: public read" on storage.objects for select using (bucket_id = 'vehicle-photos')$p$;
    execute $p$create policy "vehicle photos: owner write" on storage.objects for insert to authenticated
      with check (bucket_id = 'vehicle-photos' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "documents: owner or admin read" on storage.objects for select to authenticated
      using (bucket_id = 'driver-documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))$p$;
    execute $p$create policy "documents: owner write" on storage.objects for insert to authenticated
      with check (bucket_id = 'driver-documents' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "documents: owner delete" on storage.objects for delete to authenticated
      using (bucket_id = 'driver-documents' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
end $storage$;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------
do $rt$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.trips, public.ride_requests, public.ride_offers,
      public.driver_locations, public.notifications, public.payments;
  end if;
end $rt$;

-- ---------------------------------------------------------------------------
-- Optional: pg_cron sweeper for expired offers (enable pg_cron in the
-- Supabase dashboard; clients also expire offers lazily).
-- ---------------------------------------------------------------------------
do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('waka-expire-offers', '* * * * *', 'select public.expire_stale_offers()');
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end $cron$;

-- ===== 20261201000006_views.sql =====
-- Read models for the dashboards. security_invoker = on means the caller's
-- RLS applies to every underlying table, so these never widen access.

create view public.v_trips with (security_invoker = on) as
select t.*,
  pp.full_name as passenger_name, pp.phone as passenger_phone, pp.email as passenger_email,
  dp.full_name as driver_name, dp.phone as driver_phone,
  v.make as vehicle_make, v.model as vehicle_model, v.color as vehicle_color, v.plate_number,
  s.rate_per_minute_kobo, s.commission_bps,
  dl.lat as driver_lat, dl.lng as driver_lng, dl.heading as driver_heading, dl.updated_at as driver_location_at
from public.trips t
left join public.profiles pp on pp.id = t.passenger_id
left join public.profiles dp on dp.id = t.driver_id
left join public.vehicles v on v.id = t.vehicle_id
left join public.fare_snapshots s on s.trip_id = t.id
left join public.driver_locations dl on dl.driver_id = t.driver_id;

create view public.v_drivers with (security_invoker = on) as
select d.*, p.full_name, p.email, p.phone, p.avatar_url, p.account_status, p.created_at as joined_at,
  v.id as vehicle_id, v.make, v.model, v.year, v.color, v.plate_number, v.category,
  l.lat, l.lng, l.updated_at as location_updated_at,
  (select count(*) from public.trips t where t.driver_id = d.user_id and t.status = 'completed')::int as completed_trips,
  (select coalesce(sum(e.net_kobo), 0) from public.driver_earnings e where e.driver_id = d.user_id)::bigint as net_earnings_kobo,
  (select count(*) from public.driver_documents x where x.driver_id = d.user_id)::int as document_count
from public.driver_profiles d
join public.profiles p on p.id = d.user_id
left join public.vehicles v on v.driver_id = d.user_id and v.is_active
left join public.driver_locations l on l.driver_id = d.user_id;

create view public.v_passengers with (security_invoker = on) as
select p.id, p.full_name, p.email, p.phone, p.avatar_url, p.account_status, p.suspension_reason, p.created_at, p.is_demo,
  pp.rating_avg, pp.rating_count,
  exists (select 1 from public.driver_profiles d where d.user_id = p.id and d.status <> 'incomplete') as is_driver,
  (select count(*) from public.trips t where t.passenger_id = p.id)::int as trip_count,
  (select count(*) from public.trips t where t.passenger_id = p.id and t.status = 'completed')::int as completed_trips,
  (select coalesce(sum(x.amount_kobo), 0) from public.payments x where x.passenger_id = p.id and x.status in ('success', 'refunded'))::bigint as total_spent_kobo,
  (select count(*) from public.support_tickets s where s.category = 'report_user' and s.message ilike '%' || p.id::text || '%')::int as reports
from public.profiles p
left join public.passenger_profiles pp on pp.user_id = p.id
where not exists (select 1 from public.admin_users a where a.user_id = p.id);

create view public.v_payments with (security_invoker = on) as
select x.*, p.full_name as passenger_name, t.dropoff_address, t.driver_id
from public.payments x
left join public.profiles p on p.id = x.passenger_id
left join public.trips t on t.id = x.trip_id;

create view public.v_transactions with (security_invoker = on) as
select x.*, p.full_name as user_name
from public.transactions x left join public.profiles p on p.id = x.user_id;

create view public.v_withdrawals with (security_invoker = on) as
select w.*, p.full_name as driver_name, p.phone as driver_phone
from public.withdrawal_requests w join public.profiles p on p.id = w.driver_id;

create view public.v_tickets with (security_invoker = on) as
select s.*, p.full_name as user_name, p.email as user_email,
  (select d.id from public.disputes d where d.ticket_id = s.id limit 1) as dispute_id
from public.support_tickets s join public.profiles p on p.id = s.user_id;

create view public.v_disputes with (security_invoker = on) as
select d.*, p.full_name as raised_by_name, t.total_fare_kobo, t.passenger_id, t.driver_id
from public.disputes d join public.profiles p on p.id = d.raised_by join public.trips t on t.id = d.trip_id;

create view public.v_ride_requests with (security_invoker = on) as
select r.*, p.full_name as passenger_name,
  (select count(*) from public.ride_offers o where o.ride_request_id = r.id)::int as offers_made,
  (select t.id from public.trips t where t.ride_request_id = r.id) as trip_id
from public.ride_requests r join public.profiles p on p.id = r.passenger_id;

create view public.v_audit_logs with (security_invoker = on) as
select a.*, p.full_name as actor_name, p.email as actor_email
from public.audit_logs a left join public.profiles p on p.id = a.actor_id;

grant select on public.v_trips, public.v_drivers, public.v_passengers, public.v_payments, public.v_transactions,
  public.v_withdrawals, public.v_tickets, public.v_disputes, public.v_ride_requests, public.v_audit_logs to authenticated;
revoke all on public.v_trips, public.v_drivers, public.v_passengers, public.v_payments, public.v_transactions,
  public.v_withdrawals, public.v_tickets, public.v_disputes, public.v_ride_requests, public.v_audit_logs from anon;

-- ===== 20261201000007_payment_methods_and_verification.sql =====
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

-- ===== 20261202000001_wallet_enums.sql =====
-- Enum additions live in their own migration: a new enum value cannot be
-- used in the same transaction that adds it.
alter type public.withdrawal_status add value if not exists 'processing';
alter type public.withdrawal_status add value if not exists 'failed';
alter type public.transaction_type add value if not exists 'wallet_topup';
create type public.wallet_entry_type as enum (
  'topup', 'ride_payment', 'ride_earning', 'withdrawal', 'withdrawal_reversal',
  'refund', 'adjustment', 'cancellation_fee_payment', 'cancellation_fee_earning');

-- ===== 20261202000002_wallets.sql =====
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

-- ===== 20261202000003_harden_search_path.sql =====
-- Pin search_path on helper functions (Supabase security advisor 0011).
alter function public.div_round_half_up(bigint, bigint) set search_path = public, pg_temp;
alter function public.set_updated_at() set search_path = public, pg_temp;
alter function public.metered_fare_kobo(bigint, bigint) set search_path = public, pg_temp;
alter function public.waiting_fee_kobo(bigint, integer, bigint) set search_path = public, pg_temp;
alter function public.compute_fare_breakdown(bigint, bigint, public.fare_snapshots) set search_path = public, pg_temp;
alter function public.snapshot_from_config(public.fare_configurations) set search_path = public, pg_temp;
alter function public.new_meter() set search_path = public, pg_temp;
alter function public.meter_step(public.meter_acc, public.fare_snapshots, double precision, double precision, timestamptz, double precision, double precision, timestamptz) set search_path = public, pg_temp;
alter function public.haversine_m(double precision, double precision, double precision, double precision) set search_path = public, pg_temp;
alter function public.trip_meter_acc(public.trips) set search_path = public, pg_temp;

-- ===== 20261202000004_dev_driver_helpers.sql =====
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

-- ===== 20261202000005_push_and_cron.sql =====
-- Push notifications: every new notification asks the send-push edge function
-- to deliver it (asynchronously, via pg_net). Offer expiry sweeper via pg_cron.
do $ext$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then create extension if not exists pg_net with schema extensions; end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then create extension if not exists pg_cron; end if;
end $ext$;

create or replace function public.dispatch_push()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare url text := coalesce(public.get_setting('push_function_url') #>> '{}', '');
begin
  if url <> '' then
    perform net.http_post(url := url, body := jsonb_build_object('notification_id', new.id),
                          headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 5000);
  end if;
  return new;
exception when others then
  return new; -- never block the app because push is unavailable
end $$;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications for each row execute function public.dispatch_push();
revoke execute on function public.dispatch_push() from public, anon, authenticated;

do $cron$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;
  perform cron.unschedule('waka-expire-offers') where exists (select 1 from cron.job where jobname = 'waka-expire-offers');
  perform cron.schedule('waka-expire-offers', '* * * * *', 'select public.expire_stale_offers()');
end $cron$;

-- ===== 20261203000001_family_and_friends.sql =====
-- Family & Friends: book rides for up to 3 saved people (children, parents,
-- friends). The booker pays and tracks the ride; the rider gets a 4-digit
-- code that the driver must enter to start the trip. Drivers never see it.

create table public.trusted_contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 80),
  phone text check (phone is null or phone ~ '^\+?[0-9 ]{7,20}$'),
  relationship text not null default 'friend' check (relationship in ('child', 'parent', 'spouse', 'sibling', 'relative', 'friend', 'colleague', 'other')),
  is_child boolean not null default false,
  notes text check (notes is null or char_length(notes) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index trusted_contacts_owner_idx on public.trusted_contacts (owner_id);
create trigger trusted_contacts_updated_at before update on public.trusted_contacts for each row execute function public.set_updated_at();

alter table public.ride_requests
  add column rider_contact_id uuid references public.trusted_contacts (id) on delete set null,
  add column rider_name text,
  add column rider_phone text,
  add column rider_relationship text,
  add column rider_is_child boolean not null default false,
  add column booked_for_other boolean not null default false;

alter table public.trips
  add column rider_contact_id uuid references public.trusted_contacts (id) on delete set null,
  add column rider_name text,
  add column rider_phone text,
  add column rider_relationship text,
  add column rider_is_child boolean not null default false,
  add column booked_for_other boolean not null default false,
  add column rider_code_verified_at timestamptz;

-- The pickup code lives apart from rides so drivers (who can read their trips) never see it.
create table public.rider_codes (
  ride_request_id uuid primary key references public.ride_requests (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now()
);

alter table public.trusted_contacts enable row level security;
alter table public.rider_codes enable row level security;
create policy trusted_contacts_own on public.trusted_contacts for select using (owner_id = auth.uid() or public.is_admin());
create policy rider_codes_booker on public.rider_codes for select using (public.owns_ride_request(ride_request_id));
revoke all on public.trusted_contacts, public.rider_codes from anon;
revoke insert, update, delete, truncate on public.trusted_contacts, public.rider_codes from authenticated;
grant select on public.trusted_contacts, public.rider_codes to authenticated;
grant all on public.trusted_contacts, public.rider_codes to service_role;

-- ---------------------------------------------------------------------------
-- Managing people (max 3)
-- ---------------------------------------------------------------------------
create or replace function public.save_trusted_contact(p_id uuid, p_full_name text, p_phone text, p_relationship text, p_is_child boolean default false, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  c public.trusted_contacts;
begin
  if p_id is null then
    perform 1 from public.profiles where id = uid for update; -- serialise the limit check
    if (select count(*) from public.trusted_contacts where owner_id = uid) >= 3 then
      raise exception 'You can save up to 3 family & friends. Remove one to add someone new.' using hint = 'contact_limit';
    end if;
    insert into public.trusted_contacts (owner_id, full_name, phone, relationship, is_child, notes)
    values (uid, trim(p_full_name), nullif(trim(p_phone), ''), coalesce(p_relationship, 'friend'), coalesce(p_is_child, false) or p_relationship = 'child', nullif(trim(p_notes), ''))
    returning * into c;
  else
    update public.trusted_contacts set full_name = trim(p_full_name), phone = nullif(trim(p_phone), ''),
      relationship = coalesce(p_relationship, relationship), is_child = coalesce(p_is_child, false) or p_relationship = 'child', notes = nullif(trim(p_notes), '')
    where id = p_id and owner_id = uid returning * into c;
    if c.id is null then raise exception 'Contact not found'; end if;
  end if;
  return to_jsonb(c);
end $$;

create or replace function public.delete_trusted_contact(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if exists (select 1 from public.ride_requests where rider_contact_id = p_id and passenger_id = uid and status = 'searching')
     or exists (select 1 from public.trips where rider_contact_id = p_id and passenger_id = uid and status in ('accepted', 'arrived', 'in_progress')) then
    raise exception 'This person has a ride in progress. You can remove them after it ends.';
  end if;
  delete from public.trusted_contacts where id = p_id and owner_id = uid;
end $$;

-- ---------------------------------------------------------------------------
-- Booking for someone
-- ---------------------------------------------------------------------------
-- Stamp the chosen rider onto the request (set for this transaction by request_ride_for_contact).
create or replace function public.stamp_ride_rider()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cid uuid := nullif(current_setting('waka.rider_contact', true), '')::uuid;
  c public.trusted_contacts;
begin
  if cid is null then return new; end if;
  select * into c from public.trusted_contacts where id = cid and owner_id = new.passenger_id;
  if c.id is null then raise exception 'Family & friends contact not found'; end if;
  new.rider_contact_id := c.id; new.rider_name := c.full_name; new.rider_phone := c.phone;
  new.rider_relationship := c.relationship; new.rider_is_child := c.is_child; new.booked_for_other := true;
  return new;
end $$;
create trigger ride_requests_stamp_rider before insert on public.ride_requests for each row execute function public.stamp_ride_rider();

create or replace function public.issue_rider_code()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.booked_for_other then
    insert into public.rider_codes (ride_request_id, code) values (new.id, lpad((floor(random() * 10000))::int::text, 4, '0'));
  end if;
  return new;
end $$;
create trigger ride_requests_issue_code after insert on public.ride_requests for each row execute function public.issue_rider_code();

-- Trips inherit the rider from their request.
create or replace function public.copy_ride_rider()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.ride_requests;
begin
  select * into r from public.ride_requests where id = new.ride_request_id;
  if r.booked_for_other then
    new.rider_contact_id := r.rider_contact_id; new.rider_name := r.rider_name; new.rider_phone := r.rider_phone;
    new.rider_relationship := r.rider_relationship; new.rider_is_child := r.rider_is_child; new.booked_for_other := true;
  end if;
  return new;
end $$;
create trigger trips_copy_rider before insert on public.trips for each row execute function public.copy_ride_rider();

create or replace function public.request_ride_for_contact(
  p_rider_contact_id uuid,
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_est_duration_s integer default null, p_est_distance_m integer default null,
  p_route_polyline text default null, p_preferred_driver_id uuid default null,
  p_vehicle_category public.vehicle_category default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  c public.trusted_contacts;
  r jsonb;
begin
  select * into c from public.trusted_contacts where id = p_rider_contact_id and owner_id = uid;
  if c.id is null then raise exception 'Family & friends contact not found'; end if;
  if exists (select 1 from public.ride_requests where rider_contact_id = c.id and status = 'searching')
     or exists (select 1 from public.trips where rider_contact_id = c.id and status in ('accepted', 'arrived', 'in_progress')) then
    raise exception '% already has a ride in progress', c.full_name;
  end if;
  perform set_config('waka.rider_contact', c.id::text, true);
  r := public.request_ride(p_pickup_lat, p_pickup_lng, p_pickup_address, p_dropoff_lat, p_dropoff_lng, p_dropoff_address,
                           p_est_duration_s, p_est_distance_m, p_route_polyline, p_preferred_driver_id, p_vehicle_category);
  perform set_config('waka.rider_contact', '', true);
  return r || jsonb_build_object('rider_name', c.full_name,
    'rider_code', (select code from public.rider_codes where ride_request_id = (r ->> 'ride_request_id')::uuid));
end $$;

-- Starting a ride booked for someone needs their code.
drop function if exists public.driver_start_trip(uuid);
create or replace function public.driver_start_trip(p_trip_id uuid, p_rider_code text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.trips := public.lock_trip_for_driver(p_trip_id);
  s public.fare_snapshots;
  waited bigint;
  wfee bigint;
begin
  if t.status not in ('accepted', 'arrived') then raise exception 'Trip is % — cannot start', t.status; end if;
  -- Rides booked for family/friends need the rider's 4-digit code (child safety).
  if t.booked_for_other then
    if p_rider_code is null or not exists (select 1 from public.rider_codes c where c.ride_request_id = t.ride_request_id and c.code = trim(p_rider_code)) then
      perform public.log_trip_event(t.id, 'rider_code_rejected');
      raise exception 'Ask % for their 4-digit WAKA code and enter it to start the trip', coalesce(t.rider_name, 'the rider')
        using errcode = 'P0001', hint = 'rider_code_required';
    end if;
    update public.trips set rider_code_verified_at = now() where id = t.id;
  end if;
  select * into s from public.fare_snapshots where trip_id = t.id;
  waited := round(extract(epoch from (now() - coalesce(t.arrived_at, now()))) * 1000)::bigint;
  wfee := public.waiting_fee_kobo(waited, s.free_waiting_seconds, s.waiting_rate_per_minute_kobo);
  update public.trips set
    status = 'in_progress', arrived_at = coalesce(arrived_at, now()), started_at = now(),
    waiting_ms = waited, waiting_fee_kobo = wfee, meter_state = 'idle', meter_updated_at = now(),
    current_fare_kobo = s.base_fare_kobo + s.booking_fee_kobo + wfee
  where id = t.id;
  perform public.log_trip_event(t.id, 'started', jsonb_build_object('waiting_ms', waited, 'rate_per_minute_kobo', s.rate_per_minute_kobo));
  return public.get_trip_view(t.id);
end $$;

-- Drivers see who they're actually picking up.
drop function if exists public.get_my_offers();
create or replace function public.get_my_offers()
returns table (
  offer_id uuid, ride_request_id uuid, expires_at timestamptz, pickup_distance_m integer,
  pickup_address text, pickup_lat double precision, pickup_lng double precision,
  dropoff_address text, dropoff_lat double precision, dropoff_lng double precision,
  est_duration_s integer, est_distance_m integer, est_fare_kobo bigint,
  passenger_name text, passenger_rating numeric, rate_per_minute_kobo bigint,
  rider_name text, rider_relationship text, rider_is_child boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  perform public.expire_stale_offers();
  return query
  select o.id, r.id, o.expires_at, o.pickup_distance_m, r.pickup_address, r.pickup_lat, r.pickup_lng,
         r.dropoff_address, r.dropoff_lat, r.dropoff_lng, r.est_duration_s, r.est_distance_m, r.est_fare_kobo,
         split_part(p.full_name, ' ', 1), pp.rating_avg, f.rate_per_minute_kobo,
         split_part(r.rider_name, ' ', 1), r.rider_relationship, coalesce(r.rider_is_child, false)
  from public.ride_offers o
  join public.ride_requests r on r.id = o.ride_request_id and r.status = 'searching'
  join public.profiles p on p.id = r.passenger_id
  left join public.passenger_profiles pp on pp.user_id = r.passenger_id
  join public.fare_configurations f on f.id = r.fare_configuration_id
  where o.driver_id = uid and o.status = 'pending' and o.expires_at > now()
  order by o.offered_at;
end $$;

-- Developer simulation passes the code automatically when acting as the demo driver.
create or replace function public.dev_driver_act(p_driver_id uuid, p_action text, p_target uuid, p_points jsonb default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_simulation();
  claims text := current_setting('request.jwt.claims', true);
  claim_sub text := current_setting('request.jwt.claim.sub', true);
  result jsonb;
begin
  if p_action not in ('accept', 'decline', 'arrive', 'start', 'ingest', 'end') then
    raise exception 'Unknown action %', p_action;
  end if;
  if not exists (select 1 from public.profiles where id = p_driver_id and is_demo) then
    raise exception 'Only demo drivers can be simulated';
  end if;
  -- Ensure the caller is a participant of what they are simulating.
  if p_action in ('arrive', 'start', 'ingest', 'end') and not exists (
      select 1 from public.trips where id = p_target and driver_id = p_driver_id and passenger_id = uid) and not public.is_admin(uid) then
    raise exception 'You can only simulate the driver of your own trip';
  end if;
  if p_action in ('accept', 'decline') and not exists (
      select 1 from public.ride_offers o join public.ride_requests r on r.id = o.ride_request_id
      where o.id = p_target and o.driver_id = p_driver_id and r.passenger_id = uid) and not public.is_admin(uid) then
    raise exception 'You can only simulate offers for your own ride requests';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_driver_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_driver_id::text, true);
  result := case p_action
    when 'accept' then public.respond_to_offer(p_target, true)
    when 'decline' then public.respond_to_offer(p_target, false)
    when 'arrive' then public.driver_mark_arrived(p_target)
    when 'start' then public.driver_start_trip(p_target, (select c.code from public.rider_codes c join public.trips t on t.ride_request_id = c.ride_request_id where t.id = p_target))
    when 'ingest' then public.ingest_trip_locations(p_target, p_points, 'simulator')
    when 'end' then public.driver_end_trip(p_target)
  end;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);
  return result;
end $$;

-- Admin read model gains the rider columns.
drop view if exists public.v_trips;
create view public.v_trips with (security_invoker = on) as
select t.*,
  pp.full_name as passenger_name, pp.phone as passenger_phone, pp.email as passenger_email,
  dp.full_name as driver_name, dp.phone as driver_phone,
  v.make as vehicle_make, v.model as vehicle_model, v.color as vehicle_color, v.plate_number,
  s.rate_per_minute_kobo, s.commission_bps,
  dl.lat as driver_lat, dl.lng as driver_lng, dl.heading as driver_heading, dl.updated_at as driver_location_at
from public.trips t
left join public.profiles pp on pp.id = t.passenger_id
left join public.profiles dp on dp.id = t.driver_id
left join public.vehicles v on v.id = t.vehicle_id
left join public.fare_snapshots s on s.trip_id = t.id
left join public.driver_locations dl on dl.driver_id = t.driver_id;
grant select on public.v_trips to authenticated;
revoke all on public.v_trips from anon;


-- ---------------------------------------------------------------------------
-- One active ride per rider (you, or each family member)
-- ---------------------------------------------------------------------------
drop index if exists public.ride_requests_one_searching_per_passenger;
create unique index ride_requests_one_searching_per_rider on public.ride_requests
  (passenger_id, coalesce(rider_contact_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'searching';
drop index if exists public.trips_one_active_per_passenger;
create unique index trips_one_active_per_rider on public.trips
  (passenger_id, coalesce(rider_contact_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status in ('accepted', 'arrived', 'in_progress');

create or replace function public.request_ride(
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_est_duration_s integer default null, p_est_distance_m integer default null,
  p_route_polyline text default null, p_preferred_driver_id uuid default null,
  p_vehicle_category public.vehicle_category default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  est jsonb;
  area uuid;
  rid uuid;
  st public.ride_request_status;
begin
  perform public.check_rate_limit('request_ride', 10, 600);
  -- One active ride per RIDER (you, or each family member); unpaid trips block all new bookings.
  if exists (select 1 from public.trips where passenger_id = uid and status = 'awaiting_payment') then
    raise exception 'You already have a trip in progress or awaiting payment. Please pay for it first.';
  end if;
  if exists (select 1 from public.trips where passenger_id = uid and status in ('accepted', 'arrived', 'in_progress')
             and rider_contact_id is not distinct from nullif(current_setting('waka.rider_contact', true), '')::uuid) then
    raise exception 'You already have a trip in progress or awaiting payment';
  end if;
  if exists (select 1 from public.ride_requests where passenger_id = uid and status = 'searching'
             and rider_contact_id is not distinct from nullif(current_setting('waka.rider_contact', true), '')::uuid) then
    raise exception 'You already have an active ride request';
  end if;
  if public.haversine_m(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng) < 50 then
    raise exception 'Pickup and destination are too close together';
  end if;
  if p_preferred_driver_id = uid then raise exception 'You cannot request a ride from yourself'; end if;

  area := public.resolve_service_area(p_pickup_lat, p_pickup_lng);
  est := public.estimate_ride(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng, p_est_duration_s, p_est_distance_m);

  insert into public.ride_requests (
    passenger_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
    est_distance_m, est_duration_s, est_fare_kobo, route_polyline, vehicle_category, preferred_driver_id,
    service_area_id, fare_configuration_id)
  values (
    uid, p_pickup_lat, p_pickup_lng, left(p_pickup_address, 300), p_dropoff_lat, p_dropoff_lng, left(p_dropoff_address, 300),
    (est ->> 'est_distance_m')::int, (est ->> 'est_duration_s')::int, (est ->> 'est_fare_kobo')::bigint,
    p_route_polyline, p_vehicle_category, p_preferred_driver_id, area, (est ->> 'fare_configuration_id')::uuid)
  returning id into rid;

  st := public.dispatch_offers(rid);
  return jsonb_build_object('ride_request_id', rid, 'status', st, 'estimate', est);
end $$;

-- The app opens your own active trip; family rides are tracked from Home.
create or replace function public.get_my_context()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then return null; end if;
  select jsonb_build_object(
    'profile', to_jsonb(p) - 'push_token',
    'roles', coalesce((select jsonb_agg(r.role) from public.user_roles r where r.user_id = uid), '[]'),
    'is_admin', public.is_admin(uid),
    'driver', (select to_jsonb(d) from public.driver_profiles d where d.user_id = uid),
    'vehicle', (select to_jsonb(v) from public.vehicles v where v.driver_id = uid and v.is_active),
    'active_trip_id', (select t.id from public.trips t where (t.driver_id = uid or (t.passenger_id = uid and not t.booked_for_other))
                         and t.status in ('accepted', 'arrived', 'in_progress', 'awaiting_payment')
                         order by t.created_at desc limit 1),
    'active_request_id', (select r.id from public.ride_requests r where r.passenger_id = uid and r.status = 'searching' and not r.booked_for_other limit 1),
    'family_contacts', (select count(*) from public.trusted_contacts c where c.owner_id = uid),
    'simulation_enabled', public.simulation_enabled(),
    'payments_mode', coalesce(public.get_setting('payments_mode') #>> '{}', 'simulated'),
    'unread_notifications', (select count(*) from public.notifications n where n.user_id = uid and n.read_at is null)
  ) into result
  from public.profiles p where p.id = uid;
  return result;
end $$;

revoke execute on function public.save_trusted_contact(uuid, text, text, text, boolean, text), public.delete_trusted_contact(uuid),
  public.request_ride_for_contact(uuid, double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid, public.vehicle_category),
  public.driver_start_trip(uuid, text), public.get_my_offers(), public.stamp_ride_rider(), public.issue_rider_code(), public.copy_ride_rider() from public, anon;
grant execute on function public.save_trusted_contact(uuid, text, text, text, boolean, text), public.delete_trusted_contact(uuid),
  public.request_ride_for_contact(uuid, double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid, public.vehicle_category),
  public.driver_start_trip(uuid, text), public.get_my_offers() to authenticated;
revoke execute on function public.stamp_ride_rider(), public.issue_rider_code(), public.copy_ride_rider() from authenticated;

-- ===== 20261204000001_rebook_and_messages.sql =====
-- Book a previous driver again (direct request, no distance limit) + in-app messages
-- between passengers and the drivers they've ridden with.

alter table public.ride_requests add column direct_booking boolean not null default false;

create or replace function public.stamp_direct_booking()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if current_setting('waka.direct_booking', true) = 'on' then
    if new.preferred_driver_id is null then raise exception 'Choose a driver for a direct booking'; end if;
    new.direct_booking := true;
    new.search_expires_at := now() + interval '3 minutes';
  end if;
  return new;
end $$;
create trigger ride_requests_stamp_direct before insert on public.ride_requests for each row execute function public.stamp_direct_booking();

create or replace function public.dispatch_offers(p_request_id uuid)
returns public.ride_request_status language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  r public.ride_requests;
  cfg public.fare_configurations;
  cand record;
  n integer := 0;
  pickup geography;
begin
  select * into r from public.ride_requests where id = p_request_id for update;
  if r.status <> 'searching' then return r.status; end if;
  select * into cfg from public.fare_configurations where id = r.fare_configuration_id;

  if exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.status = 'pending' and o.expires_at > now()) then
    return r.status;
  end if;

  if now() > r.search_expires_at then
    update public.ride_requests set status = 'no_drivers' where id = r.id;
    perform public.notify_user(r.passenger_id, 'no_drivers', 'No drivers available',
      'We could not find a driver nearby. Please try again in a few minutes.', jsonb_build_object('ride_request_id', r.id));
    return 'no_drivers';
  end if;

  pickup := st_setsrid(st_makepoint(r.pickup_lng, r.pickup_lat), 4326)::geography;

  -- Direct booking: only the chosen (previous) driver, wherever they are.
  if r.direct_booking then
    if exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.status in ('declined', 'expired', 'cancelled')) then
      update public.ride_requests set status = 'no_drivers' where id = r.id;
      perform public.notify_user(r.passenger_id, 'direct_unavailable',
        coalesce((select split_part(full_name, ' ', 1) from public.profiles where id = r.preferred_driver_id), 'Your driver') || ' can''t take this ride',
        'Send them a message, or book the nearest available driver instead.', jsonb_build_object('ride_request_id', r.id, 'driver_id', r.preferred_driver_id));
      return 'no_drivers';
    end if;
    select d.user_id, case when l.driver_id is null then null else round(st_distance(l.location, pickup))::int end as dist into cand
    from public.driver_profiles d
    join public.profiles p on p.id = d.user_id and p.account_status = 'active'
    join public.vehicles v on v.driver_id = d.user_id and v.is_active
    left join public.driver_locations l on l.driver_id = d.user_id
    where d.user_id = r.preferred_driver_id and d.status = 'approved' and d.is_online
      and not exists (select 1 from public.trips t where t.driver_id = d.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
      and not exists (select 1 from public.ride_offers o where o.driver_id = d.user_id and o.status = 'pending' and o.expires_at > now())
    limit 1;
    if not found then
      update public.ride_requests set status = 'no_drivers' where id = r.id;
      perform public.notify_user(r.passenger_id, 'direct_unavailable', 'Your driver is not available',
        'They went offline or are busy. Send them a message, or book the nearest driver instead.', jsonb_build_object('ride_request_id', r.id, 'driver_id', r.preferred_driver_id));
      return 'no_drivers';
    end if;
    insert into public.ride_offers (ride_request_id, driver_id, pickup_distance_m, expires_at)
    values (r.id, cand.user_id, cand.dist, now() + make_interval(secs => greatest(cfg.offer_timeout_seconds, 120)));
    perform public.notify_user(cand.user_id, 'ride_request', 'Direct ride request',
      coalesce((select split_part(full_name, ' ', 1) from public.profiles where id = r.passenger_id), 'A passenger') || ' (rode with you before) wants you: '
        || r.pickup_address || coalesce(' (' || round(cand.dist / 1000.0, 1) || ' km away)', ''),
      jsonb_build_object('ride_request_id', r.id, 'direct', true));
    update public.ride_requests set attempts = attempts + 1 where id = r.id;
    return 'searching';
  end if;

  for cand in
    select d.user_id, round(st_distance(l.location, pickup))::int as dist
    from public.driver_profiles d
    join public.profiles p on p.id = d.user_id and p.account_status = 'active'
    join public.driver_locations l on l.driver_id = d.user_id and l.updated_at > now() - interval '5 minutes'
    join public.vehicles v on v.driver_id = d.user_id and v.is_active
    where d.status = 'approved' and d.is_online
      and d.user_id <> r.passenger_id
      and (r.vehicle_category is null or v.category = r.vehicle_category)
      and (r.preferred_driver_id is null or d.user_id = r.preferred_driver_id
           or exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = r.preferred_driver_id))
      and not exists (select 1 from public.trips t where t.driver_id = d.user_id and t.status in ('accepted', 'arrived', 'in_progress'))
      and not exists (select 1 from public.ride_offers o where o.driver_id = d.user_id and o.status = 'pending' and o.expires_at > now())
      and not exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = d.user_id)
      and st_dwithin(l.location, pickup, cfg.search_radius_km * 1000)
    order by (d.user_id = r.preferred_driver_id) desc nulls last, dist asc, d.online_since asc nulls last
    limit case when r.preferred_driver_id is not null
                and not exists (select 1 from public.ride_offers o where o.ride_request_id = r.id and o.driver_id = r.preferred_driver_id)
               then 1 else cfg.offer_batch_size end
  loop
    insert into public.ride_offers (ride_request_id, driver_id, pickup_distance_m, expires_at)
    values (r.id, cand.user_id, cand.dist, now() + make_interval(secs => cfg.offer_timeout_seconds));
    perform public.notify_user(cand.user_id, 'ride_request', 'New ride request',
      'Pickup: ' || r.pickup_address || ' (' || round(cand.dist / 1000.0, 1) || ' km away)',
      jsonb_build_object('ride_request_id', r.id));
    n := n + 1;
  end loop;

  if n = 0 then
    update public.ride_requests set status = 'no_drivers' where id = r.id;
    perform public.notify_user(r.passenger_id, 'no_drivers', 'No drivers available',
      'All nearby drivers are busy right now. Please try again shortly.', jsonb_build_object('ride_request_id', r.id));
    return 'no_drivers';
  end if;
  update public.ride_requests set attempts = attempts + n where id = r.id;
  return 'searching';
end $$;

drop function if exists public.get_my_offers();
create or replace function public.get_my_offers()
returns table (
  offer_id uuid, ride_request_id uuid, expires_at timestamptz, pickup_distance_m integer,
  pickup_address text, pickup_lat double precision, pickup_lng double precision,
  dropoff_address text, dropoff_lat double precision, dropoff_lng double precision,
  est_duration_s integer, est_distance_m integer, est_fare_kobo bigint,
  passenger_name text, passenger_rating numeric, rate_per_minute_kobo bigint,
  rider_name text, rider_relationship text, rider_is_child boolean, is_direct boolean, rides_together integer)
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  perform public.expire_stale_offers();
  return query
  select o.id, r.id, o.expires_at, o.pickup_distance_m, r.pickup_address, r.pickup_lat, r.pickup_lng,
         r.dropoff_address, r.dropoff_lat, r.dropoff_lng, r.est_duration_s, r.est_distance_m, r.est_fare_kobo,
         split_part(p.full_name, ' ', 1), pp.rating_avg, f.rate_per_minute_kobo,
         split_part(r.rider_name, ' ', 1), r.rider_relationship, coalesce(r.rider_is_child, false), r.direct_booking,
         (select count(*)::int from public.trips tt where tt.driver_id = uid and tt.passenger_id = r.passenger_id and tt.status = 'completed')
  from public.ride_offers o
  join public.ride_requests r on r.id = o.ride_request_id and r.status = 'searching'
  join public.profiles p on p.id = r.passenger_id
  left join public.passenger_profiles pp on pp.user_id = r.passenger_id
  join public.fare_configurations f on f.id = r.fare_configuration_id
  where o.driver_id = uid and o.status = 'pending' and o.expires_at > now()
  order by o.offered_at;
end $$;

-- Has this passenger completed a trip with this driver?
create or replace function public.rode_together(p_passenger uuid, p_driver uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.trips where passenger_id = p_passenger and driver_id = p_driver and status = 'completed');
$$;

create or replace function public.request_ride_direct(
  p_driver_id uuid,
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_est_duration_s integer default null, p_est_distance_m integer default null,
  p_route_polyline text default null, p_rider_contact_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  d record;
  r jsonb;
begin
  if not public.rode_together(uid, p_driver_id) then
    raise exception 'You can only book drivers you have ridden with before' using hint = 'not_past_driver';
  end if;
  select split_part(p.full_name, ' ', 1) as name, dp.is_online, dp.status, p.account_status,
         exists (select 1 from public.trips t where t.driver_id = p_driver_id and t.status in ('accepted', 'arrived', 'in_progress')) as busy
    into d
  from public.driver_profiles dp join public.profiles p on p.id = dp.user_id where dp.user_id = p_driver_id;
  if d.status is distinct from 'approved' or d.account_status <> 'active' then
    raise exception 'This driver is not taking rides on WAKA at the moment' using hint = 'driver_unavailable';
  end if;
  if not d.is_online then
    raise exception '% is offline right now. Send them a message to ask when they are available.', d.name using hint = 'driver_offline';
  end if;
  if d.busy then
    raise exception '% is on another trip right now. Try again in a little while or send them a message.', d.name using hint = 'driver_busy';
  end if;
  perform set_config('waka.direct_booking', 'on', true);
  if p_rider_contact_id is null then
    r := public.request_ride(p_pickup_lat, p_pickup_lng, p_pickup_address, p_dropoff_lat, p_dropoff_lng, p_dropoff_address,
                             p_est_duration_s, p_est_distance_m, p_route_polyline, p_driver_id, null);
  else
    r := public.request_ride_for_contact(p_rider_contact_id, p_pickup_lat, p_pickup_lng, p_pickup_address, p_dropoff_lat, p_dropoff_lng, p_dropoff_address,
                             p_est_duration_s, p_est_distance_m, p_route_polyline, p_driver_id, null);
  end if;
  perform set_config('waka.direct_booking', '', true);
  return r || jsonb_build_object('driver_name', d.name, 'direct', true);
end $$;

-- Drivers I've ridden with, with live availability.
create or replace function public.get_my_past_drivers(p_lat double precision default null, p_lng double precision default null)
returns table (
  driver_id uuid, full_name text, avatar_url text, rating numeric, trips_together integer, last_trip_at timestamptz,
  vehicle_make text, vehicle_model text, vehicle_color text, plate_number text, vehicle_category public.vehicle_category,
  availability text, distance_m integer, conversation_id uuid, unread integer)
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  return query
  with mine as (
    select t.driver_id, count(*)::int as n, max(t.completed_at) as last_at
    from public.trips t where t.passenger_id = uid and t.status = 'completed' and t.driver_id is not null
    group by t.driver_id)
  select m.driver_id, p.full_name, p.avatar_url, dp.rating_avg, m.n, m.last_at,
         v.make, v.model, v.color, v.plate_number, v.category,
         case when dp.status <> 'approved' or p.account_status <> 'active' then 'unavailable'
              when not dp.is_online then 'offline'
              when exists (select 1 from public.trips t where t.driver_id = m.driver_id and t.status in ('accepted', 'arrived', 'in_progress')) then 'busy'
              else 'online' end,
         case when p_lat is null or l.driver_id is null or not dp.is_online then null
              else round(st_distance(l.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography))::int end,
         c.id,
         (select count(*)::int from public.messages msg where msg.conversation_id = c.id and msg.sender_id <> uid and msg.read_at is null)
  from mine m
  join public.profiles p on p.id = m.driver_id
  join public.driver_profiles dp on dp.user_id = m.driver_id
  left join public.vehicles v on v.driver_id = m.driver_id and v.is_active
  left join public.driver_locations l on l.driver_id = m.driver_id
  left join public.conversations c on c.passenger_id = uid and c.driver_id = m.driver_id
  order by (case when dp.is_online then 0 else 1 end), m.last_at desc nulls last;
end $$;

-- ------------------------------------------------------------------ Messages
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  unique (passenger_id, driver_id),
  check (passenger_id <> driver_id)
);
create index conversations_driver_idx on public.conversations (driver_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'availability_check', 'available', 'not_available')),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);

create or replace function public.is_conversation_member(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.conversations c where c.id = p_conversation_id and auth.uid() in (c.passenger_id, c.driver_id));
$$;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
create policy conversations_member on public.conversations for select using (auth.uid() in (passenger_id, driver_id) or public.is_admin());
create policy messages_member on public.messages for select using (public.is_conversation_member(conversation_id) or public.is_admin());
revoke all on public.conversations, public.messages from anon;
revoke insert, update, delete, truncate on public.conversations, public.messages from authenticated;
grant select on public.conversations, public.messages to authenticated;
grant all on public.conversations, public.messages to service_role;

-- Open (or create) a chat with someone I've had a completed trip with. Works from either side.
create or replace function public.start_conversation(p_other_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  pid uuid; did uuid; cid uuid;
begin
  if public.rode_together(uid, p_other_id) then pid := uid; did := p_other_id;
  elsif public.rode_together(p_other_id, uid) then pid := p_other_id; did := uid;
  else raise exception 'You can only message people you have completed a WAKA trip with';
  end if;
  insert into public.conversations (passenger_id, driver_id) values (pid, did)
  on conflict (passenger_id, driver_id) do update set passenger_id = excluded.passenger_id
  returning id into cid;
  return cid;
end $$;

create or replace function public.send_chat_message(p_conversation_id uuid, p_body text, p_kind text default 'text')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  c public.conversations;
  m public.messages;
  other uuid;
  me text;
begin
  select * into c from public.conversations where id = p_conversation_id;
  if c.id is null or uid not in (c.passenger_id, c.driver_id) then raise exception 'Conversation not found'; end if;
  if p_kind not in ('text', 'availability_check', 'available', 'not_available') then raise exception 'Unknown message type'; end if;
  if p_kind = 'availability_check' and uid <> c.passenger_id then raise exception 'Only passengers can ask about availability'; end if;
  if p_kind in ('available', 'not_available') and uid <> c.driver_id then raise exception 'Only drivers can answer availability'; end if;
  perform public.check_rate_limit('send_chat_message', 30, 60);
  insert into public.messages (conversation_id, sender_id, kind, body) values (c.id, uid, p_kind, left(trim(p_body), 1000)) returning * into m;
  update public.conversations set last_message_at = m.created_at where id = c.id;
  other := case when uid = c.passenger_id then c.driver_id else c.passenger_id end;
  select split_part(full_name, ' ', 1) into me from public.profiles where id = uid;
  perform public.notify_user(other, 'message',
    case p_kind when 'availability_check' then coalesce(me, 'A passenger') || ' asks if you''re available'
                when 'available' then coalesce(me, 'Your driver') || ' is available ✅'
                when 'not_available' then coalesce(me, 'Your driver') || ' isn''t available right now'
                else coalesce(me, 'New message') end,
    left(m.body, 140), jsonb_build_object('conversation_id', c.id));
  return to_jsonb(m);
end $$;

create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  if not public.is_conversation_member(p_conversation_id) then raise exception 'Conversation not found'; end if;
  update public.messages set read_at = now() where conversation_id = p_conversation_id and sender_id <> uid and read_at is null;
  update public.notifications set read_at = now() where user_id = uid and type = 'message' and read_at is null and data ->> 'conversation_id' = p_conversation_id::text;
end $$;

create or replace function public.get_my_conversations()
returns table (
  conversation_id uuid, other_id uuid, other_name text, other_avatar_url text, my_role text,
  other_availability text, last_message text, last_kind text, last_sender_is_me boolean, last_message_at timestamptz, unread integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_active_user();
begin
  return query
  select c.id, o.id, o.full_name, o.avatar_url,
         case when c.passenger_id = uid then 'passenger' else 'driver' end,
         case when c.passenger_id <> uid then null
              when dp.status <> 'approved' then 'unavailable'
              when not dp.is_online then 'offline'
              when exists (select 1 from public.trips t where t.driver_id = c.driver_id and t.status in ('accepted', 'arrived', 'in_progress')) then 'busy'
              else 'online' end,
         lm.body, lm.kind, lm.sender_id = uid, coalesce(lm.created_at, c.created_at),
         (select count(*)::int from public.messages x where x.conversation_id = c.id and x.sender_id <> uid and x.read_at is null)
  from public.conversations c
  join public.profiles o on o.id = case when c.passenger_id = uid then c.driver_id else c.passenger_id end
  left join public.driver_profiles dp on dp.user_id = c.driver_id
  left join lateral (select * from public.messages m where m.conversation_id = c.id order by m.created_at desc limit 1) lm on true
  where uid in (c.passenger_id, c.driver_id)
  order by coalesce(lm.created_at, c.created_at) desc;
end $$;

create or replace function public.get_conversation(p_conversation_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.assert_active_user();
  c public.conversations;
  o public.profiles;
begin
  select * into c from public.conversations where id = p_conversation_id;
  if c.id is null or uid not in (c.passenger_id, c.driver_id) then raise exception 'Conversation not found'; end if;
  select * into o from public.profiles where id = case when c.passenger_id = uid then c.driver_id else c.passenger_id end;
  return jsonb_build_object(
    'id', c.id, 'my_role', case when c.passenger_id = uid then 'passenger' else 'driver' end,
    'other', jsonb_build_object('id', o.id, 'full_name', o.full_name, 'avatar_url', o.avatar_url),
    'driver_id', c.driver_id,
    'availability', (select case when dp.status <> 'approved' then 'unavailable' when not dp.is_online then 'offline'
        when exists (select 1 from public.trips t where t.driver_id = c.driver_id and t.status in ('accepted', 'arrived', 'in_progress')) then 'busy'
        else 'online' end from public.driver_profiles dp where dp.user_id = c.driver_id),
    'vehicle', (select jsonb_build_object('make', v.make, 'model', v.model, 'color', v.color, 'plate_number', v.plate_number)
                from public.vehicles v where v.driver_id = c.driver_id and v.is_active limit 1),
    'trips_together', (select count(*) from public.trips t where t.passenger_id = c.passenger_id and t.driver_id = c.driver_id and t.status = 'completed'));
end $$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.conversations;
  end if;
end $$;

-- get_my_context: unread chat count
create or replace function public.unread_messages_count()
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
  where auth.uid() in (c.passenger_id, c.driver_id) and m.sender_id <> auth.uid() and m.read_at is null;
$$;

revoke execute on function public.stamp_direct_booking(), public.rode_together(uuid, uuid) from public, anon, authenticated;
revoke execute on function
  public.request_ride_direct(uuid, double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid),
  public.get_my_past_drivers(double precision, double precision), public.start_conversation(uuid), public.send_chat_message(uuid, text, text),
  public.mark_conversation_read(uuid), public.get_my_conversations(), public.get_conversation(uuid), public.unread_messages_count(),
  public.is_conversation_member(uuid), public.get_my_offers() from public, anon;
grant execute on function
  public.request_ride_direct(uuid, double precision, double precision, text, double precision, double precision, text, integer, integer, text, uuid),
  public.get_my_past_drivers(double precision, double precision), public.start_conversation(uuid), public.send_chat_message(uuid, text, text),
  public.mark_conversation_read(uuid), public.get_my_conversations(), public.get_conversation(uuid), public.unread_messages_count(),
  public.is_conversation_member(uuid), public.get_my_offers() to authenticated;
