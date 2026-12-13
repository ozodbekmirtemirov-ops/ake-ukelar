# Настройка Supabase

Займёт около 20 минут. Всё делается в браузере, кроме шага 6 (нужен компьютер с Node.js).

## 1. Создайте проект

1. Зайдите на [supabase.com](https://supabase.com) → **New project**.
2. Название: `ake-ukelar`. Регион: **South Asia (Mumbai)** или **Singapore** — ближе к Казахстану.
3. Придумайте и сохраните пароль базы данных.
4. Подождите 1–2 минуты, пока проект запустится.

> На бесплатном тарифе можно держать 2 активных проекта. Если лимит занят — поставьте ненужный проект на паузу или перейдите на Pro.

## 2. Запустите миграции

Откройте **SQL Editor → New query**, вставьте содержимое файла и нажмите **Run**. Строго по порядку:

| № | Файл | Что делает |
|---|---|---|
| 1 | `supabase/migrations/001_schema.sql` | таблицы, связи, индексы, автосоздание профиля |
| 2 | `supabase/migrations/002_rls.sql` | защита: доступ только участникам пространства |
| 3 | `supabase/migrations/003_storage.sql` | приватное хранилище фото `photos` (до 15 МБ, только изображения) |
| 4 | `supabase/migrations/004_realtime_triggers.sql` | «кто создал/изменил», realtime, автоархив поездок |
| 5 | `supabase/migrations/005_cron.sql` | **позже**, на шаге 7 |

Все файлы можно запускать повторно — ничего не сломается и не задвоится.

## 3. Закройте регистрацию посторонних

**Authentication → Sign In / Providers → Email**:
- **Allow new users to sign up** — выключить (аккаунты создаёте только вы);
- **Confirm email** — можно оставить, пользователей вы создаёте с галочкой «Auto Confirm».

## 4. Адрес сайта

**Authentication → URL Configuration**:
- **Site URL** — адрес опубликованного сайта, например `https://ВАШ-ЛОГИН.github.io/ake-ukelar/`;
- **Redirect URLs** — добавьте тот же адрес и `http://localhost:8080/` для локальной проверки.

## 5. Ключи для сайта (config.js)

**Project Settings → API** (или **Data API / API Keys**):
- **Project URL** → в `config.js` в `SUPABASE_URL`;
- **anon public** или **publishable** ключ → в `SUPABASE_ANON_KEY`.

> Ключ `service_role` / `secret` никогда не вставляйте в `config.js` — он даёт полный доступ к базе.

## 6. Push-уведомления (VAPID и edge-функции)

На компьютере с установленным [Node.js](https://nodejs.org):

```bash
# 1) сгенерировать пару VAPID-ключей
npx web-push generate-vapid-keys
```

Публичный ключ (Public Key) впишите в `config.js` → `VAPID_PUBLIC_KEY`.

```bash
# 2) Supabase CLI
npx supabase login
npx supabase link --project-ref ВАШ_PROJECT_REF     # из адреса https://ВАШ_PROJECT_REF.supabase.co

# 3) секреты (только на сервере, не в сайте)
npx supabase secrets set \
  VAPID_PUBLIC_KEY="ПУБЛИЧНЫЙ_КЛЮЧ" \
  VAPID_PRIVATE_KEY="ПРИВАТНЫЙ_КЛЮЧ" \
  VAPID_SUBJECT="mailto:ваша@почта.com" \
  CRON_SECRET="придумайте-длинную-случайную-строку"

# 4) выложить функции (из папки проекта, где лежит папка supabase/)
npx supabase functions deploy notify
npx supabase functions deploy reminders --no-verify-jwt
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` и `SUPABASE_SERVICE_ROLE_KEY` Supabase передаёт функциям сам.

**Без командной строки:** Edge Functions → **Deploy a new function → Via Editor**. Создайте `notify` и `reminders`,
вставьте `index.ts` и файл `_shared/push.ts` (в редакторе путь `../_shared/push.ts` замените на `./push.ts` и положите файл рядом).
Для `reminders` выключите **Enforce JWT verification**. Секреты: **Edge Functions → Secrets**.

## 7. Напоминания каждые 5 минут (cron)

1. **Database → Extensions** — включите `pg_cron` и `pg_net` (скрипт тоже попробует включить их сам).
2. Откройте `supabase/migrations/005_cron.sql`, замените:
   - `<PROJECT_REF>` — на ID проекта;
   - `<CRON_SECRET>` — на ту же строку, что в шаге 6.
3. Запустите в SQL Editor. Секрет сохранится в **Vault**, а не в тексте задания.
4. Проверка: **Integrations → Cron → ake-reminders** — задание есть, запуски идут каждые 5 минут.
   Логи функции: **Edge Functions → reminders → Logs** (ответ вида `{"ok":true,"start":0,...}`).

Что делает `reminders`:
- за N минут до задачи — «У тебя запланировано занятие. Не забудь начать!» (N выбирает каждый брат в настройках);
- когда час прошёл, а задача не отмечена — «Задача не отмечена»;
- в 08:00–23:00 за прошедший час без отметки — «Этот час пока не отмечен. Чем ты занимался?»;
- переводит закончившиеся поездки в архив (никогда не удаляет).

## 8. Проверка безопасности

**Advisors → Security Advisor** — должно быть без красных предупреждений по RLS.
Простой тест: создайте четвёртый тестовый аккаунт, не добавляйте его в пространство и войдите им — он не должен увидеть ни задач, ни фото.
