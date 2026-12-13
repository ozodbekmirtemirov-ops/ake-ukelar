-- AKE UKELAR — 002: Row Level Security
-- Доступ только у участников общего рабочего пространства. Сервер проверяет права сам,
-- клиентским проверкам не доверяем.

create or replace function public.ake_is_member(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ake_workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.ake_shares_workspace(other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ake_workspace_members a
    join public.ake_workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = (select auth.uid()) and b.user_id = other
  );
$$;

revoke all on function public.ake_is_member(uuid) from public;
revoke all on function public.ake_shares_workspace(uuid) from public;
grant execute on function public.ake_is_member(uuid) to authenticated;
grant execute on function public.ake_shares_workspace(uuid) to authenticated;

-- workspace_id дочерних строк обязан совпадать с workspace_id поездки (нельзя «подсунуть» чужую поездку)
create or replace function public.ake_enforce_trip_workspace()
returns trigger language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select t.workspace_id into ws from public.ake_trips t where t.id = new.trip_id;
  if ws is null then raise exception 'Поездка не найдена'; end if;
  new.workspace_id := ws;   -- сервер сам проставляет правильное пространство
  if tg_table_name = 'ake_hourly_tasks' then
    if not exists (select 1 from public.ake_daily_plans d
                   where d.id = new.daily_plan_id and d.trip_id = new.trip_id and d.date = new.date) then
      raise exception 'daily_plan не соответствует поездке и дате';
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['ake_daily_plans','ake_hourly_tasks','ake_hour_checkins','ake_photos','ake_day_memories'] loop
    execute format('drop trigger if exists %I_ws on public.%I', t, t);
    execute format('create trigger %I_ws before insert or update on public.%I
                    for each row execute function public.ake_enforce_trip_workspace()', t, t);
  end loop;
end $$;

-- Включаем RLS
alter table public.ake_profiles            enable row level security;
alter table public.ake_workspaces          enable row level security;
alter table public.ake_workspace_members   enable row level security;
alter table public.ake_trips               enable row level security;
alter table public.ake_daily_plans         enable row level security;
alter table public.ake_hourly_tasks        enable row level security;
alter table public.ake_hour_checkins       enable row level security;
alter table public.ake_photos              enable row level security;
alter table public.ake_day_memories        enable row level security;
alter table public.ake_push_subscriptions  enable row level security;
alter table public.ake_notification_prefs  enable row level security;
alter table public.ake_notifications       enable row level security;
alter table public.ake_sent_reminders      enable row level security;   -- без политик: только service_role

-- profiles
drop policy if exists ake_profiles_select on public.ake_profiles;
create policy ake_profiles_select on public.ake_profiles for select to authenticated
  using (id = (select auth.uid()) or public.ake_shares_workspace(id));
drop policy if exists ake_profiles_update on public.ake_profiles;
create policy ake_profiles_update on public.ake_profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- workspaces / members: только чтение (состав меняет владелец через SQL/seed)
drop policy if exists ake_workspaces_select on public.ake_workspaces;
create policy ake_workspaces_select on public.ake_workspaces for select to authenticated
  using (public.ake_is_member(id));
drop policy if exists ake_workspaces_update on public.ake_workspaces;
create policy ake_workspaces_update on public.ake_workspaces for update to authenticated
  using (public.ake_is_member(id)) with check (public.ake_is_member(id));
drop policy if exists ake_members_select on public.ake_workspace_members;
create policy ake_members_select on public.ake_workspace_members for select to authenticated
  using (public.ake_is_member(workspace_id));

-- Общие таблицы: полный доступ для участников пространства
do $$
declare t text;
begin
  foreach t in array array['ake_trips','ake_daily_plans','ake_hourly_tasks','ake_photos','ake_day_memories'] loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('drop policy if exists %I_insert on public.%I', t, t);
    execute format('drop policy if exists %I_update on public.%I', t, t);
    execute format('drop policy if exists %I_delete on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.ake_is_member(workspace_id))', t, t);
    execute format('create policy %I_insert on public.%I for insert to authenticated with check (public.ake_is_member(workspace_id))', t, t);
    execute format('create policy %I_update on public.%I for update to authenticated using (public.ake_is_member(workspace_id)) with check (public.ake_is_member(workspace_id))', t, t);
    execute format('create policy %I_delete on public.%I for delete to authenticated using (public.ake_is_member(workspace_id))', t, t);
  end loop;
end $$;

-- Отметки «чем занимался»: видят все участники, меняет только автор
drop policy if exists ake_checkins_select on public.ake_hour_checkins;
create policy ake_checkins_select on public.ake_hour_checkins for select to authenticated
  using (public.ake_is_member(workspace_id));
drop policy if exists ake_checkins_insert on public.ake_hour_checkins;
create policy ake_checkins_insert on public.ake_hour_checkins for insert to authenticated
  with check (user_id = (select auth.uid()) and public.ake_is_member(workspace_id));
drop policy if exists ake_checkins_update on public.ake_hour_checkins;
create policy ake_checkins_update on public.ake_hour_checkins for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.ake_is_member(workspace_id));
drop policy if exists ake_checkins_delete on public.ake_hour_checkins;
create policy ake_checkins_delete on public.ake_hour_checkins for delete to authenticated
  using (user_id = (select auth.uid()));

-- Push-подписки и настройки уведомлений — только свои
drop policy if exists ake_push_own on public.ake_push_subscriptions;
create policy ake_push_own on public.ake_push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists ake_prefs_own on public.ake_notification_prefs;
create policy ake_prefs_own on public.ake_notification_prefs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Уведомления: получатель читает и отмечает прочитанными; создаёт сервер (edge function)
drop policy if exists ake_notif_select on public.ake_notifications;
create policy ake_notif_select on public.ake_notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists ake_notif_update on public.ake_notifications;
create policy ake_notif_update on public.ake_notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists ake_notif_delete on public.ake_notifications;
create policy ake_notif_delete on public.ake_notifications for delete to authenticated
  using (user_id = (select auth.uid()));

-- Анонимы не видят ничего (только таблицы AKE — другие таблицы проекта не трогаем)
do $$
declare t text;
begin
  foreach t in array array['ake_profiles','ake_workspaces','ake_workspace_members','ake_trips','ake_daily_plans','ake_hourly_tasks','ake_hour_checkins','ake_photos','ake_day_memories','ake_push_subscriptions','ake_notification_prefs','ake_notifications','ake_sent_reminders'] loop
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
