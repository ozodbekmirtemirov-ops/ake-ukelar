-- AKE UKELAR — 001: таблицы, связи, ограничения, индексы
-- Запускать первым. Можно запускать повторно (idempotent).

create extension if not exists pgcrypto;

-- Профили участников (в ТЗ — таблица users). Пароли хранит Supabase Auth (bcrypt), здесь их нет.
create table if not exists public.ake_profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null default '',
  email       text,
  color       text not null default '#f5b544',
  created_at  timestamptz not null default now()
);

-- Общее рабочее пространство (в ТЗ — shared_workspace)
create table if not exists public.ake_workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.ake_workspace_members (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.ake_workspaces(id) on delete cascade,
  user_id       uuid not null references public.ake_profiles(id) on delete cascade,
  role          text not null default 'member' check (role in ('owner','member')),
  created_at    timestamptz not null default now(),
  unique (workspace_id, user_id)
);
create index if not exists ake_workspace_members_user_idx on public.ake_workspace_members(user_id);

create table if not exists public.ake_trips (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.ake_workspaces(id) on delete cascade,
  title         text not null default 'Наша поездка',
  description   text,
  arrival_at    timestamptz not null,
  departure_at  timestamptz not null,
  timezone      text not null default 'Asia/Almaty',
  cover_path    text,
  status        text not null default 'active' check (status in ('active','archived')),
  created_by    uuid references public.ake_profiles(id) on delete set null,
  updated_by    uuid references public.ake_profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint trips_dates_chk check (departure_at > arrival_at),
  constraint trips_title_len check (char_length(title) <= 120)
);
create index if not exists ake_trips_ws_idx on public.ake_trips(workspace_id, arrival_at desc);

create table if not exists public.ake_daily_plans (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.ake_workspaces(id) on delete cascade,
  trip_id       uuid not null references public.ake_trips(id) on delete cascade,
  date          date not null,
  title         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (trip_id, date)
);

create table if not exists public.ake_hourly_tasks (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.ake_workspaces(id) on delete cascade,
  trip_id        uuid not null references public.ake_trips(id) on delete cascade,
  daily_plan_id  uuid not null references public.ake_daily_plans(id) on delete cascade,
  date           date not null,
  hour           int  not null check (hour between 0 and 23),
  title          text not null check (char_length(title) between 1 and 200),
  description    text check (char_length(description) <= 2000),
  category       text not null default 'other'
                 check (category in ('food','walk','trip','sport','rest','family','fun','photo','other')),
  status         text not null default 'planned'
                 check (status in ('planned','in_progress','done','missed','cancelled')),
  skip_reason    text check (char_length(skip_reason) <= 500),
  created_by     uuid references public.ake_profiles(id) on delete set null,
  updated_by     uuid references public.ake_profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (trip_id, date, hour)
);
create index if not exists ake_hourly_tasks_trip_date_idx on public.ake_hourly_tasks(trip_id, date);
create index if not exists ake_hourly_tasks_ws_idx on public.ake_hourly_tasks(workspace_id);

create table if not exists public.ake_hour_checkins (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.ake_workspaces(id) on delete cascade,
  trip_id       uuid not null references public.ake_trips(id) on delete cascade,
  date          date not null,
  hour          int  not null check (hour between 0 and 23),
  user_id       uuid not null default auth.uid() references public.ake_profiles(id) on delete cascade,
  note          text check (char_length(note) <= 1000),
  wasted        boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (trip_id, date, hour, user_id)
);
create index if not exists ake_hour_checkins_trip_date_idx on public.ake_hour_checkins(trip_id, date);

create table if not exists public.ake_photos (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.ake_workspaces(id) on delete cascade,
  trip_id       uuid not null references public.ake_trips(id) on delete cascade,
  date          date not null,
  storage_path  text not null unique,
  width         int,
  height        int,
  caption       text check (char_length(caption) <= 300),
  description   text check (char_length(description) <= 3000),
  uploaded_by   uuid references public.ake_profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists ake_photos_trip_date_idx on public.ake_photos(trip_id, date, created_at);

create table if not exists public.ake_day_memories (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.ake_workspaces(id) on delete cascade,
  trip_id       uuid not null references public.ake_trips(id) on delete cascade,
  date          date not null,
  title         text check (char_length(title) <= 200),
  description   text check (char_length(description) <= 5000),
  updated_by    uuid references public.ake_profiles(id) on delete set null,
  updated_at    timestamptz not null default now(),
  unique (trip_id, date)
);

create table if not exists public.ake_push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references public.ake_profiles(id) on delete cascade,
  endpoint      text not null unique,
  subscription  jsonb not null,
  user_agent    text,
  created_at    timestamptz not null default now()
);
create index if not exists ake_push_subscriptions_user_idx on public.ake_push_subscriptions(user_id);

create table if not exists public.ake_notification_prefs (
  user_id          uuid primary key default auth.uid() references public.ake_profiles(id) on delete cascade,
  reminders        boolean not null default true,
  missed           boolean not null default true,
  schedule_changes boolean not null default true,
  photos           boolean not null default true,
  events           boolean not null default true,
  checkins         boolean not null default true,
  lead_minutes     int not null default 10 check (lead_minutes between 0 and 120),
  updated_at       timestamptz not null default now()
);

create table if not exists public.ake_notifications (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.ake_workspaces(id) on delete cascade,
  user_id       uuid not null references public.ake_profiles(id) on delete cascade,
  actor_id      uuid references public.ake_profiles(id) on delete set null,
  type          text not null,
  message       text not null check (char_length(message) <= 500),
  read          boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists ake_notifications_user_idx on public.ake_notifications(user_id, created_at desc);

create table if not exists public.ake_sent_reminders (
  id       uuid primary key default gen_random_uuid(),
  task_id  uuid not null,
  kind     text not null,
  sent_at  timestamptz not null default now(),
  unique (task_id, kind)
);

-- Аккаунты братьев: логины вида имя@ake.local. Проект Supabase общий с другим приложением,
-- поэтому AKE обслуживает ТОЛЬКО пользователей @ake.local и не трогает остальных.
-- Единственное общее пространство создаётся здесь; новые аккаунты @ake.local попадают в него автоматически.
insert into public.ake_workspaces (name)
select 'AKE UKELAR' where not exists (select 1 from public.ake_workspaces);

create or replace function public.ake_handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare ws uuid; n int;
begin
  if lower(coalesce(new.email, '')) not like '%@ake.local' then
    return new;
  end if;
  insert into public.ake_profiles (id, email, name)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data->>'name', ''), initcap(split_part(new.email, '@', 1))))
  on conflict (id) do nothing;
  insert into public.ake_notification_prefs (user_id) values (new.id) on conflict do nothing;
  select id into ws from public.ake_workspaces order by created_at limit 1;
  select count(*) into n from public.ake_workspace_members where workspace_id = ws;
  insert into public.ake_workspace_members (workspace_id, user_id, role)
  values (ws, new.id, case when n = 0 then 'owner' else 'member' end)
  on conflict (workspace_id, user_id) do nothing;
  return new;
end $$;
revoke all on function public.ake_handle_new_user() from public, anon, authenticated;

drop trigger if exists ake_on_auth_user_created on auth.users;
create trigger ake_on_auth_user_created after insert on auth.users
  for each row execute function public.ake_handle_new_user();
