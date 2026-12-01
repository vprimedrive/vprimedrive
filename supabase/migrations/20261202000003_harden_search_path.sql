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
