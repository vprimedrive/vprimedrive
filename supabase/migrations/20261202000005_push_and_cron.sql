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
