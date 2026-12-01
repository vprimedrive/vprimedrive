-- VPrime Drive — core schema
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
