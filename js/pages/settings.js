import * as bg from '../bgrotator.js';
// SETTINGS — настройки поездки (TRIP SETTINGS), уведомления, участники, профиль, установка, выход.
import { h, toast, sheet, confirmDialog, heroBackground, avatar, spinner } from '../ui.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as api from '../api.js';
import * as push from '../push.js';
import { sb } from '../supabase.js';
import { zonedToUtc } from '../time.js';
import * as config from '../../config.js';

const APP_VERSION = config.APP_VERSION || '1.0.0';

const TIMEZONES = [
  ['Asia/Almaty', 'Казахстан — Алматы, Астана (UTC+5)'],
  ['Asia/Aqtobe', 'Казахстан — Актобе, Атырау (UTC+5)'],
  ['Asia/Tashkent', 'Узбекистан — Ташкент (UTC+5)'],
  ['Europe/Moscow', 'Москва (UTC+3)'],
];

const PREF_ROWS = [
  ['reminders', 'Напоминания перед задачами', 'bell'],
  ['missed', 'Невыполненные задачи', 'alert-triangle'],
  ['schedule_changes', 'Изменения общего расписания', 'calendar-clock'],
  ['photos', 'Новые фотографии', 'image'],
  ['events', 'Важные события поездки', 'sparkles'],
  ['checkins', 'Вопрос «Чем ты занимался?»', 'message-circle'],
];

// beforeinstallprompt приходит рано — ловим его сразу при загрузке модуля
if (typeof window !== 'undefined' && !window.__akeInstallHooked) {
  window.__akeInstallHooked = true;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__deferredInstallPrompt = e;
    document.dispatchEvent(new CustomEvent('ake:installable'));
  });
}

injectStyles();

export async function mount(root) {
  let alive = true;
  root.classList.add('settings-page');
  const offs = [];

  const tripSection = h('section', { class: 'settings-section' });
  const bgSection = h('section', { class: 'settings-section' });
  const notifSection = h('section', { class: 'settings-section' });
  const membersSection = h('section', { class: 'settings-section' });
  const profileSection = h('section', { class: 'settings-section' });
  const installSection = h('section', { class: 'settings-section' });
  const accountSection = h('section', { class: 'settings-section' });

  root.replaceChildren(
    h('header', { class: 'hero hero-compact' },
      heroBackground(config.BACKGROUNDS?.trip || 'assets/bg/trip.jpg'),
      h('div', { class: 'hero-content' },
        h('div', { class: 'eyebrow' }, 'TRIP SETTINGS'),
        h('h1', {}, 'Настройки'),
        h('p', { class: 'muted' }, 'Изменения сразу видят все трое'))),
    h('div', { class: 'settings-stack' },
      tripSection, bgSection, notifSection, membersSection, profileSection, installSection, accountSection,
      h('p', { class: 'settings-version muted' }, `AKE UKELAR · версия ${APP_VERSION} · Every Hour Matters`)),
  );

  // ================= поездка =================
  function renderTrip() {
    const trip = store.state.trip;
    const kids = [title('Поездка', 'plane')];
    if (!trip) {
      kids.push(h('div', { class: 'card glass' },
        h('p', { class: 'muted' }, 'Активной поездки нет. Создайте её — укажите даты приезда и отъезда.'),
        tripForm(null)));
    } else {
      kids.push(
        h('div', { class: 'card glass' }, tripForm(trip)),
        coverCard(trip),
        h('div', { class: 'card glass settings-row-actions' },
          h('a', { class: 'btn btn-ghost', href: '#/trips' }, icon('archive', 18), ' История поездок'),
          h('button', { class: 'btn btn-ghost', onClick: openNewTrip }, icon('plus', 18), ' Новая поездка'),
          h('button', { class: 'btn btn-ghost danger', onClick: () => archive(trip) }, icon('archive', 18), ' В архив')),
      );
    }
    tripSection.replaceChildren(...kids);
  }

  function tripForm(trip, onDone) {
    const tzNow = trip?.timezone || config.DEFAULT_TZ || 'Asia/Almaty';
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const tzList = [...TIMEZONES];
    if (browserTz && !tzList.some(([v]) => v === browserTz)) tzList.push([browserTz, `Часовой пояс телефона (${browserTz})`]);
    if (!tzList.some(([v]) => v === tzNow)) tzList.push([tzNow, tzNow]);

    const fTitle = h('input', { class: 'input', maxlength: 120, placeholder: 'Название поездки', value: 'Зима 2025–2026' });
    fTitle.value = trip?.title || 'Зима 2025–2026';
    const fDesc = h('textarea', { class: 'textarea', rows: 2, maxlength: 1000, placeholder: 'Короткое описание (необязательно)' });
    fDesc.value = trip?.description || '';
    const fTz = h('select', { class: 'select' }, tzList.map(([v, l]) => h('option', { value: v }, l)));
    fTz.value = tzNow;
    const fArr = h('input', { class: 'input', type: 'datetime-local' });
    const fDep = h('input', { class: 'input', type: 'datetime-local' });
    if (!trip) fDesc.value = 'Зимняя встреча трёх братьев в Казахстане';
    if (trip) { fArr.value = toLocalInput(trip.arrival_at, tzNow); fDep.value = toLocalInput(trip.departure_at, tzNow); }
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, trip ? 'Сохранить изменения' : 'Создать поездку');

    // при смене часового пояса показываем те же моменты в новом поясе (для существующей поездки)
    fTz.addEventListener('change', () => {
      if (!trip) return;
      fArr.value = toLocalInput(trip.arrival_at, fTz.value);
      fDep.value = toLocalInput(trip.departure_at, fTz.value);
    });

    const form = h('form', { class: 'settings-form', onSubmit: async (e) => {
      e.preventDefault();
      const tz = fTz.value;
      if (!fArr.value || !fDep.value) return toast('Укажите дату приезда и дату отъезда', { type: 'error' });
      const arrival = fromLocalInput(fArr.value, tz);
      const departure = fromLocalInput(fDep.value, tz);
      if (!(departure > arrival)) return toast('Дата отъезда должна быть позже даты приезда', { type: 'error' });
      const payload = {
        title: fTitle.value.trim() || 'Зима 2025–2026',
        description: fDesc.value.trim() || null,
        arrival_at: arrival.toISOString(),
        departure_at: departure.toISOString(),
        timezone: tz,
      };
      btn.disabled = true; btn.textContent = 'Сохраняем…';
      try {
        if (trip) {
          await api.updateTrip(trip.id, payload);
          toast('Даты поездки сохранены — братья увидят их сразу', { type: 'success' });
          api.notify?.('trip', `обновил даты поездки «${payload.title}»`, { url: '#/home' });
        } else {
          const created = await api.createTrip(payload);
          if (created?.id) await store.setActiveTrip(created.id);
          toast('Поездка создана', { type: 'success' });
          api.notify?.('trip', `создал поездку «${payload.title}»`, { url: '#/home' });
        }
        onDone?.();
      } catch (err) {
        toast(err.message || 'Не удалось сохранить', { type: 'error' });
      } finally {
        btn.disabled = false; btn.textContent = trip ? 'Сохранить изменения' : 'Создать поездку';
      }
    } },
      field('Название', fTitle),
      field('Описание', fDesc),
      field('Часовой пояс поездки', fTz, 'Обратный отсчёт и часы расписания считаются по этому поясу.'),
      h('div', { class: 'settings-two' },
        field('Приезд в Казахстан', fArr),
        field('Отъезд из Казахстана', fDep)),
      btn);
    return form;
  }

  function coverCard(trip) {
    const img = h('div', { class: 'settings-cover' }, h('span', { class: 'muted small' }, 'Обложка не выбрана'));
    if (trip.cover_path) {
      api.photoUrls([trip.cover_path]).then((m) => {
        const url = m?.get?.(trip.cover_path);
        if (url && alive) img.replaceChildren(h('img', { src: url, alt: 'Обложка поездки' }));
      }).catch(() => {});
    }
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/heic' });
    input.hidden = true;
    const btn = h('button', { class: 'btn btn-ghost', onClick: () => input.click() }, icon('camera', 18), ' Выбрать фото');
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) return toast('Можно выбрать только фотографию', { type: 'error' });
      if (file.size > 15 * 1024 * 1024) return toast('Фото больше 15 МБ — выберите поменьше', { type: 'error' });
      btn.disabled = true; btn.replaceChildren(spinner(), ' Загружаем…');
      try {
        await api.setTripCover(trip.id, file);
        toast('Обложка обновлена', { type: 'success' });
      } catch (e) {
        toast(e.message || 'Не удалось загрузить обложку', { type: 'error' });
      } finally {
        btn.disabled = false; btn.replaceChildren(icon('camera', 18), ' Выбрать фото');
        input.value = '';
      }
    });
    return h('div', { class: 'card glass settings-cover-card' },
      h('div', { class: 'settings-label' }, 'Обложка поездки'),
      img,
      h('p', { class: 'muted small' }, 'Используется на главной и в истории поездок. Лучше горизонтальное фото.'),
      btn, input);
  }

  function openNewTrip() {
    let s;
    s = sheet({ title: 'Новая поездка', content: tripForm(null, () => s?.close()) });
  }

  async function archive(trip) {
    const ok = await confirmDialog({
      title: 'Отправить поездку в архив?',
      text: 'Расписание и фотографии сохранятся в «Истории поездок». Ничего не удаляется.',
      okText: 'В архив',
    });
    if (!ok) return;
    try {
      await api.archiveTrip(trip.id);
      toast('Поездка сохранена в архиве', { type: 'success' });
      api.notify?.('trip', `перенёс поездку «${trip.title}» в архив`, { url: '#/trips' });
    } catch (e) {
      toast(e.message || 'Не удалось архивировать', { type: 'error' });
    }
  }

  // ================= уведомления =================
  async function renderNotifications() {
    const kids = [title('Уведомления', 'bell')];
    const card = h('div', { class: 'card glass' });
    kids.push(card);
    notifSection.replaceChildren(...kids);

    let supported = false;
    try { supported = await push.isSupported(); } catch { supported = false; }
    if (!supported) {
      let why = '';
      try { why = await push.supportExplanation(); } catch { why = ''; }
      card.replaceChildren(
        h('div', { class: 'settings-warn' }, icon('alert-triangle', 20),
          h('div', {}, h('b', {}, 'Push-уведомления недоступны на этом устройстве'),
            h('p', { class: 'muted small' }, why || 'Браузер не поддерживает Web Push. На iPhone установите сайт на главный экран (iOS 16.4+) и откройте его оттуда.'))));
      return;
    }

    let perm = 'default';
    try { perm = await push.permission(); } catch {}
    let subscribed = perm === 'granted';
    try { if (typeof push.isSubscribed === 'function') subscribed = await push.isSubscribed(); } catch {}

    const status = h('div', { class: 'settings-push-status' });
    const toggleBtn = h('button', { class: 'btn btn-primary btn-block' });

    function paintStatus() {
      if (perm === 'denied') {
        status.replaceChildren(icon('bell-off', 18), h('span', {}, 'Уведомления запрещены в настройках браузера. Разрешите их для этого сайта и вернитесь сюда.'));
        toggleBtn.hidden = true;
        return;
      }
      toggleBtn.hidden = false;
      if (subscribed) {
        status.replaceChildren(h('span', { class: 'dot ok' }), h('span', {}, 'Push-уведомления включены на этом устройстве'));
        toggleBtn.className = 'btn btn-ghost btn-block';
        toggleBtn.textContent = 'Выключить на этом устройстве';
      } else {
        status.replaceChildren(h('span', { class: 'dot' }), h('span', {}, 'На этом устройстве уведомления выключены'));
        toggleBtn.className = 'btn btn-primary btn-block';
        toggleBtn.textContent = 'Включить уведомления';
      }
    }
    toggleBtn.addEventListener('click', async () => {
      toggleBtn.disabled = true;
      try {
        if (subscribed) {
          await push.unsubscribe();
          subscribed = false;
          toast('Уведомления выключены на этом устройстве');
        } else {
          await push.subscribe();
          subscribed = true;
          toast('Готово! Уведомления включены', { type: 'success' });
        }
      } catch (e) {
        toast(e.message || 'Не удалось изменить подписку', { type: 'error' });
      } finally {
        try { perm = await push.permission(); } catch {}
        toggleBtn.disabled = false;
        paintStatus();
      }
    });
    paintStatus();

    // категории
    let prefs = {};
    try { prefs = (await push.getPrefs()) || {}; } catch (e) { prefs = {}; }
    const save = debounce(async () => {
      try { await push.savePrefs(prefs); toast('Настройки уведомлений сохранены', { type: 'success', timeout: 1500 }); }
      catch (e) { toast(e.message || 'Не удалось сохранить настройки', { type: 'error' }); }
    }, 500);

    const toggles = PREF_ROWS.map(([key, label, ic]) => {
      const cb = h('input', { type: 'checkbox' });
      cb.checked = prefs[key] !== false;
      cb.addEventListener('change', () => { prefs[key] = cb.checked; save(); });
      return h('label', { class: 'row switch-row' },
        h('span', { class: 'switch-ic' }, icon(ic, 18)),
        h('span', { class: 'grow' }, label),
        h('span', { class: 'switch' }, cb, h('i')));
    });
    const lead = h('select', { class: 'select select-sm' },
      [0, 5, 10, 15, 30, 60].map((m) => h('option', { value: String(m) },
        m === 0 ? 'В момент начала' : `За ${m} мин`)));
    lead.value = String(Number(prefs.lead_minutes ?? 10));
    lead.addEventListener('change', () => { prefs.lead_minutes = Number(lead.value); save(); });

    card.replaceChildren(
      status, toggleBtn,
      h('div', { class: 'settings-label', style: { marginTop: '16px' } }, 'Что присылать'),
      h('div', { class: 'list' }, toggles),
      h('label', { class: 'row' }, h('span', { class: 'switch-ic' }, icon('clock', 18)),
        h('span', { class: 'grow' }, 'Напоминать о задаче'), lead),
      h('p', { class: 'muted small' }, 'Настройки категорий общие для всех ваших устройств. Подписку нужно включить на каждом телефоне отдельно.'));
  }

  // ================= участники =================
  // ================= фото на фоне =================
  async function renderBg() {
    const grid = h('div', { class: 'bgset-grid' });
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    const status = h('div', { class: 'muted small' });
    const addBtn = h('button', { class: 'btn btn-primary', onClick: () => input.click() }, icon('upload', 18), ' Добавить фото');
    input.addEventListener('change', async () => {
      const files = input.files; if (!files?.length) return;
      addBtn.disabled = true;
      try {
        await api.uploadBackgrounds(files, (i, n) => { status.textContent = i < n ? `Загрузка ${i + 1} из ${n}…` : 'Готово'; });
        toast('Фото добавлены на фон', { type: 'success' });
        await bg.refresh(); await fill();
      } catch (e) { toast(e.message, { type: 'error' }); }
      finally { addBtn.disabled = false; input.value = ''; }
    });
    async function fill() {
      grid.replaceChildren(h('div', { class: 'muted small' }, 'Загрузка…'));
      try {
        const paths = await api.listBackgrounds();
        const urls = await api.photoUrls(paths);
        status.textContent = paths.length ? `${paths.length} фото · сменяются каждые 7 секунд вместе с фото из галереи` : 'Пока пусто. Добавьте фото братьев — они будут сменяться на фоне всех экранов.';
        grid.replaceChildren(...paths.map((p) => h('div', { class: 'bgset-item', style: { backgroundImage: `url("${urls.get(p) || ''}")` } },
          h('button', { class: 'bgset-del', 'aria-label': 'Удалить', onClick: async () => {
            if (!(await confirmDialog({ title: 'Убрать фото с фона?', okText: 'Удалить', danger: true }))) return;
            try { await api.deleteBackground(p); await bg.refresh(); await fill(); } catch (e) { toast(e.message, { type: 'error' }); }
          } }, icon('x', 16)))));
      } catch (e) { grid.replaceChildren(h('div', { class: 'muted small' }, e.message)); }
    }
    bgSection.replaceChildren(title('Фото на фоне', 'image'),
      h('div', { class: 'card glass' },
        h('p', { class: 'muted small' }, 'Хранятся в закрытом хранилище — видят только трое после входа.'),
        grid, status, h('div', { class: 'settings-row-actions' }, addBtn), input));
    fill();
  }

  async function renderMembers() {
    const list = h('div', { class: 'list' }, spinner());
    membersSection.replaceChildren(title('Участники', 'users'), h('div', { class: 'card glass' }, list,
      h('p', { class: 'muted small' }, 'У всех троих одно общее пространство: одинаковые даты, расписание, фото и статистика.')));
    let roles = new Map();
    try {
      if (sb && store.state.workspace?.id) {
        const { data } = await sb.from('ake_workspace_members').select('user_id, role').eq('workspace_id', store.state.workspace.id);
        roles = new Map((data || []).map((r) => [r.user_id, r.role]));
      }
    } catch {}
    const members = store.state.members instanceof Map ? [...store.state.members.values()] : [];
    if (!alive) return;
    list.replaceChildren(...(members.length ? members.map((p) =>
      h('div', { class: 'row member-row' },
        avatar(p.id, 40),
        h('div', { class: 'grow' },
          h('div', {}, p.name || p.email || 'Участник', p.id === store.state.user?.id ? h('span', { class: 'muted' }, ' · это ты') : null),
          h('div', { class: 'muted small' }, p.email || '')),
        h('span', { class: 'chip chip-sm' }, roles.get(p.id) === 'owner' ? 'Владелец' : 'Участник')))
      : [h('p', { class: 'muted' }, 'Участники не найдены')]));
  }

  // ================= профиль =================
  function renderProfile() {
    const p = store.state.profile || {};
    const name = h('input', { class: 'input', maxlength: 40, placeholder: 'Как тебя называть' });
    name.value = p.name || '';
    const btn = h('button', { class: 'btn btn-ghost', type: 'submit' }, 'Сохранить');
    profileSection.replaceChildren(title('Мой профиль', 'users'),
      h('form', { class: 'card glass settings-form', onSubmit: async (e) => {
        e.preventDefault();
        const v = name.value.trim();
        if (!v) return toast('Имя не может быть пустым', { type: 'error' });
        btn.disabled = true;
        try {
          const { error } = await sb.from('ake_profiles').update({ name: v }).eq('id', store.state.user.id);
          if (error) throw error;
          if (store.state.profile) store.state.profile.name = v;
          const m = store.state.members?.get?.(store.state.user.id);
          if (m) m.name = v;
          toast('Имя сохранено', { type: 'success' });
          renderMembers();
        } catch (err) {
          toast('Не удалось сохранить имя: ' + (err.message || ''), { type: 'error' });
        } finally { btn.disabled = false; }
      } },
        h('div', { class: 'row' }, store.state.user ? avatar(store.state.user.id, 48) : null,
          h('div', { class: 'grow' }, h('div', { class: 'settings-label' }, 'Имя'), name)),
        h('div', { class: 'muted small' }, store.state.user?.email || ''),
        btn));
  }

  // ================= установка =================
  function renderInstall() {
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const ua = navigator.userAgent;
    const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const card = h('div', { class: 'card glass' });
    installSection.replaceChildren(title('Установить на главный экран', 'smartphone'), card);
    if (standalone) {
      card.append(h('div', { class: 'settings-push-status' }, h('span', { class: 'dot ok' }), h('span', {}, 'AKE UKELAR уже установлен как приложение')));
      return;
    }
    const promptBtn = h('button', { class: 'btn btn-primary btn-block' }, icon('download', 18), ' Установить приложение');
    promptBtn.hidden = !window.__deferredInstallPrompt;
    promptBtn.addEventListener('click', async () => {
      const ev = window.__deferredInstallPrompt;
      if (!ev) return;
      ev.prompt();
      const { outcome } = await ev.userChoice;
      window.__deferredInstallPrompt = null;
      promptBtn.hidden = true;
      if (outcome === 'accepted') toast('Приложение устанавливается', { type: 'success' });
    });
    const onInstallable = () => { promptBtn.hidden = false; };
    document.addEventListener('ake:installable', onInstallable);
    offs.push(() => document.removeEventListener('ake:installable', onInstallable));

    const iosSteps = h('div', { class: 'install-block' + (isIOS ? ' primary' : '') },
      h('div', { class: 'settings-label' }, 'iPhone (Safari)'),
      h('ol', { class: 'install-steps' },
        h('li', {}, 'Откройте сайт в ', h('b', {}, 'Safari'), '.'),
        h('li', {}, 'Нажмите кнопку «Поделиться» ', icon('share', 16), ' внизу экрана.'),
        h('li', {}, 'Выберите «На экран «Домой»» ', icon('plus', 16), ' и нажмите «Добавить».'),
        h('li', {}, 'Откройте AKE UKELAR с главного экрана и включите уведомления (нужен iOS 16.4 или новее).')));
    const androidSteps = h('div', { class: 'install-block' + (!isIOS ? ' primary' : '') },
      h('div', { class: 'settings-label' }, 'Android (Chrome)'),
      h('ol', { class: 'install-steps' },
        h('li', {}, 'Откройте сайт в ', h('b', {}, 'Chrome'), '.'),
        h('li', {}, 'Нажмите кнопку выше «Установить приложение» или меню ', icon('more-horizontal', 16), ' → «Установить приложение».'),
        h('li', {}, 'Подтвердите установку — иконка появится на главном экране.')));
    card.append(promptBtn, ...(isIOS ? [iosSteps, androidSteps] : [androidSteps, iosSteps]));
  }

  // ================= аккаунт =================
  function renderAccount() {
    accountSection.replaceChildren(
      h('button', { class: 'btn btn-ghost danger btn-block', onClick: async () => {
        const ok = await confirmDialog({ title: 'Выйти из аккаунта?', text: 'Данные останутся в общей базе. Войти можно снова в любой момент.', okText: 'Выйти', danger: true });
        if (!ok) return;
        try { await push.unsubscribe?.({ silent: true }); } catch {}
        try { await sb?.auth.signOut(); } catch {}
        location.hash = '#/login';
      } }, icon('log-out', 18), ' Выйти из аккаунта'));
  }

  renderTrip();
  renderBg();
  renderNotifications();
  renderMembers();
  renderProfile();
  renderInstall();
  renderAccount();

  // Обновления от братьев
  offs.push(store.on('trip', () => {
    // не перерисовываем форму, если пользователь прямо сейчас её редактирует
    if (tripSection.contains(document.activeElement)) {
      toast('Один из братьев обновил поездку', { timeout: 2500 });
      return;
    }
    renderTrip();
  }));

  return () => {
    alive = false;
    offs.forEach((off) => typeof off === 'function' && off());
  };
}

// ================= помощники =================
function title(text, ic) {
  return h('div', { class: 'section-title settings-title' }, icon(ic, 18), h('span', {}, text));
}
function field(label, control, hint) {
  return h('label', { class: 'settings-field' },
    h('span', { class: 'settings-label' }, label), control,
    hint ? h('span', { class: 'muted small' }, hint) : null);
}
function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** ISO (UTC) → строка для <input type="datetime-local"> в часовом поясе tz */
export function toLocalInput(iso, tz) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Строка datetime-local, понимаемая как время в поясе tz → Date (UTC) */
export function fromLocalInput(value, tz) {
  const [date, time = '00:00'] = value.split('T');
  const [hh, mm] = time.split(':').map(Number);
  return zonedToUtc(date, hh, mm, tz);
}

function injectStyles() {
  if (!document.getElementById('bgset-css')) {
    const st = document.createElement('style'); st.id = 'bgset-css';
    st.textContent = `.bgset-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0}
.bgset-item{position:relative;aspect-ratio:3/4;border-radius:14px;background:#151a22 center/cover no-repeat;overflow:hidden}
.bgset-del{position:absolute;top:6px;right:6px;width:30px;height:30px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;display:grid;place-items:center;backdrop-filter:blur(8px)}`;
    document.head.appendChild(st);
  }
  if (document.getElementById('settings-css')) return;
  const css = `
  .settings-stack{display:flex;flex-direction:column;gap:22px;padding:16px 16px 28px}
  .settings-section{display:flex;flex-direction:column;gap:10px}
  .settings-title{display:flex;align-items:center;gap:8px;padding:0 4px}
  .settings-form{display:flex;flex-direction:column;gap:12px}
  .settings-field{display:flex;flex-direction:column;gap:6px}
  .settings-label{font-size:12.5px;font-weight:600;letter-spacing:.3px;text-transform:uppercase;color:var(--muted)}
  .settings-two{display:grid;grid-template-columns:1fr;gap:12px}
  @media (min-width:420px){.settings-two{grid-template-columns:1fr 1fr}}
  .settings-form input[type=datetime-local]{min-height:48px}
  .btn-block{width:100%;justify-content:center}
  .btn-sm{padding:8px 12px;font-size:13px;min-height:36px}
  .btn.danger{color:var(--bad)}
  .settings-row-actions{display:flex;flex-wrap:wrap;gap:8px}
  .settings-row-actions .btn{flex:1 1 auto}
  .settings-cover-card{display:flex;flex-direction:column;gap:10px}
  .settings-cover{height:150px;border-radius:16px;overflow:hidden;background:rgba(255,255,255,.05);display:grid;place-items:center}
  .settings-cover img{width:100%;height:100%;object-fit:cover}
  .settings-warn{display:flex;gap:12px;align-items:flex-start;color:var(--warn)}
  .settings-warn p{margin:4px 0 0}
  .settings-push-status{display:flex;gap:10px;align-items:center;font-size:14px;margin-bottom:12px}
  .settings-push-status .dot{width:10px;height:10px;border-radius:50%;background:rgba(255,255,255,.25);flex:none}
  .settings-push-status .dot.ok{background:var(--ok);box-shadow:0 0 0 4px rgba(52,199,89,.18)}
  .switch-row{cursor:pointer;min-height:48px}
  .switch-ic{color:var(--accent);display:inline-flex}
  .switch{position:relative;width:51px;height:31px;flex:none}
  .switch input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}
  .switch i{position:absolute;inset:0;border-radius:31px;background:rgba(255,255,255,.16);transition:background .25s}
  .switch i::after{content:'';position:absolute;top:2px;left:2px;width:27px;height:27px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.3);transition:transform .25s cubic-bezier(.3,.7,.3,1)}
  .switch input:checked + i{background:var(--ok)}
  .switch input:checked + i::after{transform:translateX(20px)}
  .switch input:focus-visible + i{outline:2px solid var(--accent-2);outline-offset:2px}
  .select-sm{width:auto;min-width:140px}
  .member-row{min-height:56px}
  .chip-sm{font-size:12px;padding:4px 10px}
  .install-block{margin-top:14px;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.04)}
  .install-block.primary{background:rgba(245,181,68,.08);border:1px solid rgba(245,181,68,.2)}
  .install-steps{margin:8px 0 0;padding-left:20px;display:flex;flex-direction:column;gap:6px;font-size:14px;line-height:1.4}
  .install-steps svg{vertical-align:-3px}
  .settings-version{text-align:center;font-size:12px}
  .small{font-size:12.5px}
  .grow{flex:1;min-width:0}
  `;
  document.head.append(Object.assign(document.createElement('style'), { id: 'settings-css', textContent: css }));
}
