-- AKE UKELAR — 005: каждые 5 минут вызываем функцию reminders (напоминания, пропуски, вопрос «чем занимался»)
--
-- ПЕРЕД ЗАПУСКОМ замените две строки ниже:
--   <PROJECT_REF>  — ID проекта (Project Settings → General), например abcdefghijklmnop
--   <CRON_SECRET>  — тот же секрет, что вы задали командой `supabase secrets set CRON_SECRET=...`
-- Секрет хранится в Supabase Vault, а не в тексте задания.

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if exists (select 1 from vault.secrets where name = 'ake_project_url') then
    perform vault.update_secret((select id from vault.secrets where name = 'ake_project_url'),
                                'https://<PROJECT_REF>.supabase.co');
  else
    perform vault.create_secret('https://<PROJECT_REF>.supabase.co', 'ake_project_url');
  end if;
  if exists (select 1 from vault.secrets where name = 'ake_cron_secret') then
    perform vault.update_secret((select id from vault.secrets where name = 'ake_cron_secret'), '<CRON_SECRET>');
  else
    perform vault.create_secret('<CRON_SECRET>', 'ake_cron_secret');
  end if;
end $$;

select cron.unschedule('ake-reminders') where exists (select 1 from cron.job where jobname = 'ake-reminders');

select cron.schedule(
  'ake-reminders',
  '*/5 * * * *',
  $job$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'ake_project_url') || '/functions/v1/ake-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ake_cron_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $job$
);
