-- AKE UKELAR — 004: служебные триггеры (кто создал / изменил) и Realtime

create or replace function public.ake_set_audit()
returns trigger language plpgsql set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if tg_table_name in ('ake_trips','ake_hourly_tasks') then new.created_by := coalesce(uid, new.created_by); end if;
    if tg_table_name = 'ake_photos' then new.uploaded_by := coalesce(uid, new.uploaded_by); end if;
    if tg_table_name = 'ake_hour_checkins' then new.user_id := coalesce(uid, new.user_id); end if;
  else
    -- автора записи изменить нельзя
    if tg_table_name in ('ake_trips','ake_hourly_tasks') then new.created_by := old.created_by; new.created_at := old.created_at; end if;
    if tg_table_name = 'ake_photos' then new.uploaded_by := old.uploaded_by; new.created_at := old.created_at; new.storage_path := old.storage_path; end if;
    if tg_table_name = 'ake_hour_checkins' then new.user_id := old.user_id; end if;
  end if;
  if tg_table_name in ('ake_trips','ake_hourly_tasks','ake_day_memories') then new.updated_by := coalesce(uid, new.updated_by); end if;
  if tg_table_name in ('ake_trips','ake_hourly_tasks','ake_day_memories','ake_photos','ake_daily_plans','ake_notification_prefs') then
    new.updated_at := now();
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['ake_trips','ake_daily_plans','ake_hourly_tasks','ake_hour_checkins','ake_photos','ake_day_memories','ake_notification_prefs'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit before insert or update on public.%I
                    for each row execute function public.ake_set_audit()', t, t);
  end loop;
end $$;

-- Удалённые строки должны приходить в Realtime целиком (с workspace_id для фильтра)
alter table public.ake_trips          replica identity full;
alter table public.ake_daily_plans    replica identity full;
alter table public.ake_hourly_tasks   replica identity full;
alter table public.ake_photos         replica identity full;
alter table public.ake_day_memories   replica identity full;
alter table public.ake_hour_checkins  replica identity full;
alter table public.ake_notifications  replica identity full;

do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['ake_trips','ake_daily_plans','ake_hourly_tasks','ake_photos','ake_day_memories','ake_hour_checkins','ake_notifications'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Завершённые поездки автоматически уходят в архив (вызывается из cron/функции reminders).
-- Старые поездки никогда не удаляются автоматически.
create or replace function public.ake_archive_finished_trips()
returns int language sql security definer set search_path = '' as $$
  with u as (
    update public.ake_trips set status = 'archived'
    where status = 'active' and departure_at < now() - interval '12 hours'
    returning 1)
  select count(*)::int from u;
$$;
revoke all on function public.ake_archive_finished_trips() from public, anon, authenticated;
