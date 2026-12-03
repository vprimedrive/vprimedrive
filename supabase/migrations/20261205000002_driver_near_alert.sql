-- "Your driver is almost there": one alert per trip, when the assigned driver comes within ~600 m of the pickup.
alter table public.trips add column driver_near_notified_at timestamptz;

create or replace function public.on_driver_location_near_pickup()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  t record;
  dname text;
  car text;
begin
  for t in
    select tr.id, tr.passenger_id, tr.booked_for_other, tr.rider_name, tr.pickup_address,
           st_distance(new.location, st_setsrid(st_makepoint(tr.pickup_lng, tr.pickup_lat), 4326)::geography) as dist
    from public.trips tr
    where tr.driver_id = new.driver_id and tr.status = 'accepted' and tr.driver_near_notified_at is null
  loop
    if t.dist <= 600 then
      -- Also mark the older built-in 500 m alert as sent, so the passenger gets one clear alert, not two.
      update public.trips set driver_near_notified_at = now(), approaching_notified_at = coalesce(approaching_notified_at, now()) where id = t.id and driver_near_notified_at is null;
      if found then
        select split_part(full_name, ' ', 1) into dname from public.profiles where id = new.driver_id;
        select concat_ws(' ', color, make, model) || ' · ' || plate_number into car from public.vehicles where driver_id = new.driver_id and is_active limit 1;
        perform public.notify_user(t.passenger_id, 'driver_near',
          case when t.booked_for_other then coalesce(dname, 'The driver') || ' is almost at ' || split_part(coalesce(t.rider_name, 'the rider'), ' ', 1) || '''s pickup'
               else 'Your driver is almost there' end,
          coalesce(dname, 'Your driver') || ' is about 1–2 minutes away' || coalesce(' in a ' || car, '') || '. Please head to the pickup point.',
          jsonb_build_object('trip_id', t.id));
      end if;
    end if;
  end loop;
  return new;
end $$;
revoke execute on function public.on_driver_location_near_pickup() from public, anon, authenticated;

create trigger driver_locations_near_pickup after insert or update of location on public.driver_locations
for each row execute function public.on_driver_location_near_pickup();
