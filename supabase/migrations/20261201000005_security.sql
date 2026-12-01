-- VPrime Drive — Row Level Security, privileges, storage, realtime.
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
    perform cron.schedule('vprime-expire-offers', '* * * * *', 'select public.expire_stale_offers()');
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end $cron$;
