# Публикация в интернете

Сайту нужен **HTTPS** — без него не работают push-уведомления и установка на главный экран.
GitHub Pages и Netlify дают HTTPS бесплатно.

## Вариант 1. GitHub Pages (рекомендуется)

1. Создайте репозиторий на [github.com](https://github.com/new), например `ake-ukelar` (Public).
2. Загрузите все файлы проекта (папку `supabase/` и `docs/` тоже можно — сайту они не мешают):
   - через браузер: **Add file → Upload files**, перетащите содержимое папки, **Commit changes**;
   - или командами:
     ```bash
     git init && git add . && git commit -m "AKE UKELAR"
     git branch -M main
     git remote add origin https://github.com/ВАШ-ЛОГИН/ake-ukelar.git
     git push -u origin main
     ```
3. **Settings → Pages → Build and deployment**: Source — **Deploy from a branch**, Branch — `main`, папка `/ (root)` → **Save**.
4. Через 1–2 минуты сайт будет по адресу `https://ВАШ-ЛОГИН.github.io/ake-ukelar/`.
5. Впишите этот адрес в Supabase: **Authentication → URL Configuration → Site URL** и **Redirect URLs**.

Обновление сайта — просто загрузите изменённые файлы ещё раз. Телефоны подхватят новую версию при следующем открытии.

## Вариант 2. Netlify

1. [app.netlify.com](https://app.netlify.com) → **Add new site → Deploy manually**.
2. Перетащите папку проекта в окно. Готово — адрес вида `https://название.netlify.app`.
3. Впишите адрес в Supabase (**URL Configuration**), как в шаге 5 выше.

## Установка на телефоны и push

**iPhone:** нужен iOS **16.4 или новее**. Push работает **только** у сайта, установленного на главный экран:
Safari → «Поделиться» → «На экран «Домой»» → открыть AKE UKELAR с иконки → Настройки → «Включить уведомления».

**Android:** Chrome → кнопка «Установить приложение» в Настройках сайта (или меню ⋮ → «Установить приложение») → «Включить уведомления».

Каждый брат включает уведомления на своём телефоне отдельно. Если уведомления не приходят:
- проверьте, что в `config.js` указан `VAPID_PUBLIC_KEY` и секреты заданы в Supabase (см. SUPABASE_SETUP.md, шаг 6);
- проверьте, что разрешение не запрещено в настройках телефона;
- посмотрите логи функций `notify` и `reminders` в Supabase.
