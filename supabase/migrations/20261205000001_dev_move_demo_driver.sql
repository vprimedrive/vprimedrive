-- Developer simulation: drive a demo driver towards the pickup so the passenger can watch the car
-- approach on the map. Same guard rails as dev_driver_act: simulation must be on, the driver must be a
-- demo account, and the caller must be the passenger on that driver's active trip (or an admin).
create or replace function public.dev_move_demo_driver(p_driver_id uuid, p_lat double precision, p_lng double precision, p_heading double precision default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.assert_simulation();
begin
  if not exists (select 1 from public.profiles where id = p_driver_id and is_demo) then
    raise exception 'Only demo drivers can be simulated';
  end if;
  if not exists (select 1 from public.trips where driver_id = p_driver_id and passenger_id = uid and status in ('accepted', 'arrived'))
     and not public.is_admin(uid) then
    raise exception 'You can only move the demo driver of your own trip';
  end if;
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Invalid position'; end if;
  perform public.upsert_driver_location(p_driver_id, p_lat, p_lng, p_heading, 11, 5);
end $$;
revoke execute on function public.dev_move_demo_driver(uuid, double precision, double precision, double precision) from public, anon;
grant execute on function public.dev_move_demo_driver(uuid, double precision, double precision, double precision) to authenticated;
