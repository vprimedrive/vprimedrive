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
