-- AKE UKELAR — создание общего пространства и добавление трёх братьев.
-- 1) Сначала создайте трёх пользователей: Authentication → Users → Add user (email + пароль, Auto Confirm).
-- 2) Замените три email ниже и имена, затем выполните скрипт в SQL Editor.
-- Скрипт можно запускать повторно — дублей не будет.

do $$
declare
  ws uuid;
  emails text[] := array['brother1@example.com', 'brother2@example.com', 'brother3@example.com'];
  names  text[] := array['Брат 1', 'Брат 2', 'Брат 3'];
  colors text[] := array['#f5b544', '#5ac8fa', '#ff6b8b'];
  i int;
  uid uuid;
begin
  select id into ws from public.ake_workspaces where name = 'AKE UKELAR' limit 1;
  if ws is null then
    insert into public.ake_workspaces (name) values ('AKE UKELAR') returning id into ws;
  end if;

  for i in 1..3 loop
    select id into uid from auth.users where lower(email) = lower(emails[i]);
    if uid is null then
      raise notice 'Пользователь % не найден — сначала создайте его в Authentication → Users', emails[i];
      continue;
    end if;
    insert into public.ake_profiles (id, email, name, color) values (uid, emails[i], names[i], colors[i])
      on conflict (id) do update set name = excluded.name, color = excluded.color, email = excluded.email;
    insert into public.ake_notification_prefs (user_id) values (uid) on conflict do nothing;
    insert into public.ake_workspace_members (workspace_id, user_id, role)
      values (ws, uid, case when i = 1 then 'owner' else 'member' end)
      on conflict (workspace_id, user_id) do nothing;
    raise notice 'Добавлен: % (%)', names[i], emails[i];
  end loop;
end $$;

-- Проверка
select p.name, p.email, m.role
from public.ake_workspace_members m join public.ake_profiles p on p.id = m.user_id
join public.ake_workspaces w on w.id = m.workspace_id where w.name = 'AKE UKELAR';
