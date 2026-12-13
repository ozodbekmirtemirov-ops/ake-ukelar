import { attachRotator } from '../bgrotator.js';
// Home / Dashboard — AKE UKELAR
import * as store from '../store.js';
import * as api from '../api.js';
import { h, toast, confirmDialog, avatar, progressRing, STATUSES, CATEGORIES } from '../ui.js';
import { icon } from '../icons.js';
import * as T from '../time.js';
import * as config from '../../config.js';

const QUOTE = 'Мы не знаем, сколько ещё раз соберёмся вместе. Поэтому каждый час имеет значение.';

injectStyles();

export async function mount(root) {
  const { state } = store;
  let tasks = [];
  let heroUrl = null;
  let timer = null;
  const unsubs = [];

  const heroBg = h('div', { class: 'hm-hero-bg' });
  const heroInner = h('div', { class: 'hm-hero-inner' });
  const hero = h('section', { class: 'hm-hero' }, heroBg, h('div', { class: 'hm-hero-shade' }), heroInner);
  const body = h('div', { class: 'hm-body' });
  root.append(hero, body);

  async function resolveHero() {
    const trip = state.trip;
    let url = null;
    if (trip?.cover_path) {
      try { url = (await api.photoUrls([trip.cover_path])).get(trip.cover_path) || null; } catch { url = null; }
    }
    if (!url) url = config.BACKGROUNDS?.home || 'assets/bg/home.jpg';
    if (url !== heroUrl) {
      heroUrl = url;
      attachRotator(heroBg, url);
    }
  }

  async function loadTasks() {
    const trip = state.trip;
    if (!trip) { tasks = []; return; }
    try { tasks = await api.getTasks(trip.id, T.todayIn(store.tz())); }
    catch (e) { tasks = []; toast(e.message || 'Не удалось загрузить план', { type: 'error' }); }
  }

  function greeting(hour) {
    if (hour >= 5 && hour < 12) return 'Доброе утро';
    if (hour >= 12 && hour < 18) return 'Добрый день';
    if (hour >= 18 && hour < 23) return 'Добрый вечер';
    return 'Доброй ночи';
  }

  function tripPhase(trip) {
    const now = Date.now();
    const a = new Date(trip.arrival_at).getTime();
    const d = new Date(trip.departure_at).getTime();
    if (now < a) return 'before';
    if (now <= d) return 'during';
    return 'after';
  }

  function fmtDateTime(iso, tz) {
    try {
      return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso));
    } catch { return new Date(iso).toLocaleString('ru-RU'); }
  }

  // ---------- hero ----------
  function renderHero() {
    const tz = store.tz();
    const now = T.nowParts(tz);
    const name = state.profile?.name || '';
    heroInner.replaceChildren(
      h('div', { class: 'hm-brand' }, 'AKE UKELAR'),
      h('div', { class: 'hm-motto' }, 'Every Hour Matters'),
      h('p', { class: 'hm-quote' }, `«${QUOTE}»`),
      h('div', { class: 'hm-greet' }, `${greeting(now.hour)}${name ? ', ' + name : ''}!`),
      h('div', { class: 'hm-now glass' },
        h('div', { class: 'hm-now-item' }, icon('calendar', 18), h('span', null, `${T.formatDateRu(now.date)}, ${T.weekdayRu(now.date)}`)),
        h('div', { class: 'hm-now-item' }, icon('clock', 18), h('span', { class: 'hm-clock' }, `${pad(now.hour)}:${pad(now.minute)}`)),
      ),
    );
  }

  // ---------- trip block ----------
  const countdownEls = {};
  function renderTrip() {
    const trip = state.trip;
    const tz = store.tz();
    if (!trip) {
      return h('section', { class: 'card glass hm-card' },
        h('div', { class: 'hm-card-title' }, icon('map-pin', 20), 'Поездка ещё не создана'),
        h('p', { class: 'muted' }, 'Укажите даты приезда и отъезда — и начнётся обратный отсчёт до встречи.'),
        h('a', { class: 'btn btn-primary hm-btn', href: '#/settings' }, icon('plus', 18), 'Создать поездку'),
      );
    }
    const phase = tripPhase(trip);
    const dates = h('div', { class: 'hm-dates' },
      h('div', { class: 'hm-date' }, h('span', { class: 'muted' }, 'Приезд'), h('b', null, fmtDateTime(trip.arrival_at, tz))),
      h('div', { class: 'hm-date' }, h('span', { class: 'muted' }, 'Отъезд'), h('b', null, fmtDateTime(trip.departure_at, tz))),
    );

    if (phase === 'before') {
      const units = ['days', 'hours', 'minutes', 'seconds'];
      const labels = { days: 'дней', hours: 'часов', minutes: 'минут', seconds: 'секунд' };
      const grid = h('div', { class: 'hm-countdown' }, units.map(u => {
        countdownEls[u] = h('div', { class: 'hm-cd-num' }, '0');
        return h('div', { class: 'hm-cd-cell' }, countdownEls[u], h('div', { class: 'hm-cd-lbl' }, labels[u]));
      }));
      return h('section', { class: 'card glass hm-card' },
        h('div', { class: 'hm-card-title' }, icon('plane', 20), `До встречи — ${trip.title || 'поездка'}`),
        grid, dates);
    }

    if (phase === 'during') {
      const a = new Date(trip.arrival_at).getTime();
      const d = new Date(trip.departure_at).getTime();
      const pct = Math.max(0, Math.min(100, ((Date.now() - a) / (d - a)) * 100));
      const left = d - Date.now();
      const hoursLeft = Math.floor(left / 3600000);
      const daysLeft = Math.ceil(left / 86400000);
      countdownEls.hoursLeft = h('div', { class: 'hm-big' }, String(hoursLeft));
      countdownEls.bar = h('div', { class: 'hm-bar-fill', style: { width: pct.toFixed(1) + '%' } });
      return h('section', { class: 'card glass hm-card' },
        h('div', { class: 'hm-card-title' }, icon('heart', 20), 'Наше время вместе'),
        h('div', { class: 'hm-stats2' },
          h('div', null, h('div', { class: 'hm-big' }, String(daysLeft)), h('div', { class: 'muted' }, plural(daysLeft, 'день остался', 'дня осталось', 'дней осталось'))),
          h('div', null, countdownEls.hoursLeft, h('div', { class: 'muted' }, 'часов до отъезда')),
        ),
        h('div', { class: 'hm-bar' }, countdownEls.bar),
        h('div', { class: 'muted hm-small' }, `Прошло ${Math.round(pct)}% поездки. Каждый час на счету.`),
        dates);
    }

    // after
    const actions = [h('a', { class: 'btn btn-ghost hm-btn', href: '#/trips' }, icon('archive', 18), 'Открыть архив')];
    if (trip.status === 'active') {
      actions.unshift(h('button', {
        class: 'btn btn-primary hm-btn',
        onClick: async () => {
          const ok = await confirmDialog({ title: 'Перенести в архив?', text: 'Поездка сохранится в истории со всеми днями, планами и фотографиями.', okText: 'В архив' });
          if (!ok) return;
          try { await api.archiveTrip(trip.id); toast('Поездка сохранена в архив', { type: 'success' }); }
          catch (e) { toast(e.message || 'Ошибка', { type: 'error' }); }
        },
      }, icon('archive', 18), 'Сохранить в архив'));
    }
    return h('section', { class: 'card glass hm-card' },
      h('div', { class: 'hm-card-title' }, icon('check-circle', 20), 'Поездка завершена'),
      h('p', { class: 'muted' }, 'Спасибо за это время вместе. Воспоминания остаются в архиве.'),
      dates, h('div', { class: 'hm-actions' }, actions));
  }

  function tickCountdown() {
    const trip = state.trip;
    if (!trip) return;
    const phase = tripPhase(trip);
    if (phase === 'before' && countdownEls.days) {
      const c = T.countdown(new Date(trip.arrival_at));
      countdownEls.days.textContent = String(c.days);
      countdownEls.hours.textContent = pad(c.hours);
      countdownEls.minutes.textContent = pad(c.minutes);
      countdownEls.seconds.textContent = pad(c.seconds);
      if (c.total <= 0) renderAll();
    } else if (phase === 'during' && countdownEls.bar) {
      const a = new Date(trip.arrival_at).getTime();
      const d = new Date(trip.departure_at).getTime();
      countdownEls.hoursLeft.textContent = String(Math.max(0, Math.floor((d - Date.now()) / 3600000)));
      countdownEls.bar.style.width = Math.max(0, Math.min(100, ((Date.now() - a) / (d - a)) * 100)).toFixed(1) + '%';
      if (Date.now() > d) renderAll();
    }
  }

  // ---------- today plan ----------
  function renderToday() {
    const trip = state.trip;
    if (!trip) return null;
    const now = T.nowParts(store.tz());
    const active = tasks.filter(t => t.status !== 'cancelled' && t.title);
    const done = active.filter(t => t.status === 'done').length;
    const pct = active.length ? Math.round((done / active.length) * 100) : 0;
    const current = tasks.find(t => t.hour === now.hour && t.title);
    const upcoming = tasks.filter(t => t.hour > now.hour && t.title && t.status !== 'cancelled').sort((a, b) => a.hour - b.hour).slice(0, 3);

    const rows = [];
    if (current) rows.push(taskRow(current, true));
    upcoming.forEach(t => rows.push(taskRow(t, false)));

    return h('section', { class: 'card glass hm-card' },
      h('div', { class: 'hm-today-head' },
        h('div', null,
          h('div', { class: 'hm-card-title' }, icon('list-checks', 20), 'Сегодняшний план'),
          h('div', { class: 'muted hm-small' }, active.length ? `Выполнено ${done} из ${active.length}` : 'На сегодня пока ничего не запланировано'),
        ),
        h('div', { class: 'hm-ring' }, progressRing(pct, 64, 7), h('span', { class: 'hm-ring-lbl' }, pct + '%')),
      ),
      rows.length ? h('div', { class: 'hm-tasks' }, rows) : h('p', { class: 'muted' }, 'Свободные часы — повод что-то запланировать вместе.'),
      h('a', { class: 'btn btn-primary hm-btn', href: `#/schedule?date=${now.date}` }, icon('clock', 18), 'Открыть расписание'),
    );
  }

  function taskRow(t, isNow) {
    const st = STATUSES[t.status] || STATUSES.planned;
    const cat = CATEGORIES[t.category] || CATEGORIES.other;
    return h('a', { class: 'hm-task' + (isNow ? ' is-now' : ''), href: `#/schedule?date=${t.date}` },
      h('div', { class: 'hm-task-time' }, `${pad(t.hour)}:00`),
      h('div', { class: 'hm-task-main' },
        h('div', { class: 'hm-task-title' }, t.title),
        h('div', { class: 'hm-task-meta' },
          isNow ? h('span', { class: 'chip hm-now-chip' }, 'Сейчас') : null,
          cat ? h('span', { class: 'chip', style: { '--chip': cat.color } }, cat.label) : null,
          h('span', { class: 'chip', style: { '--chip': st.color } }, st.label)),
      ),
    );
  }

  function renderMembers() {
    const members = [...(state.members?.values?.() || [])];
    if (!members.length) return null;
    return h('section', { class: 'card glass hm-card' },
      h('div', { class: 'hm-card-title' }, icon('users', 20), 'Мы вместе'),
      h('div', { class: 'hm-members' }, members.map(m =>
        h('div', { class: 'hm-member' }, avatar(m.id, 48), h('div', { class: 'hm-member-name' }, store.memberName(m.id))))),
    );
  }

  function renderLinks() {
    return h('section', { class: 'hm-links' },
      h('a', { class: 'card glass hm-link', href: '#/trips' }, icon('archive', 22), h('span', null, 'История поездок'), icon('chevron-right', 18)),
      h('a', { class: 'card glass hm-link', href: '#/photos' }, icon('image', 22), h('span', null, 'Наши фотографии'), icon('chevron-right', 18)),
    );
  }

  function renderAll() {
    Object.keys(countdownEls).forEach(k => delete countdownEls[k]);
    renderHero();
    body.replaceChildren(...[renderTrip(), renderToday(), renderMembers(), renderLinks()].filter(Boolean));
    tickCountdown();
  }

  // initial
  renderAll();
  await Promise.all([resolveHero(), loadTasks()]);
  renderAll();

  let lastMinute = -1;
  timer = setInterval(() => {
    tickCountdown();
    const m = T.nowParts(store.tz()).minute;
    if (m !== lastMinute) { lastMinute = m; renderHero(); }
  }, 1000);

  let reloadT = null;
  unsubs.push(store.on('change', (ev) => {
    if (!ev) return;
    if (ev.table === 'hourly_tasks' || ev.table === 'daily_plans') {
      clearTimeout(reloadT);
      reloadT = setTimeout(async () => { await loadTasks(); renderAll(); }, 250);
    } else if (ev.table === 'trips') {
      resolveHero().then(renderAll);
    }
  }));
  unsubs.push(store.on('trip', async () => { await Promise.all([resolveHero(), loadTasks()]); renderAll(); }));

  const onVis = async () => { if (document.visibilityState === 'visible') { await loadTasks(); renderAll(); } };
  document.addEventListener('visibilitychange', onVis);

  return () => {
    clearInterval(timer);
    clearTimeout(reloadT);
    unsubs.forEach(u => { try { u(); } catch {} });
    document.removeEventListener('visibilitychange', onVis);
  };
}

function pad(n) { return String(n).padStart(2, '0'); }
function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

function injectStyles() {
  if (document.getElementById('hm-styles')) return;
  const s = document.createElement('style');
  s.id = 'hm-styles';
  s.textContent = `
.hm-hero{position:relative;min-height:62vh;margin:calc(-1 * env(safe-area-inset-top,0px)) 0 0;display:flex;align-items:flex-end;overflow:hidden;border-radius:0 0 32px 32px}
.hm-hero-bg{position:absolute;inset:0;background:#0b1020 center/cover no-repeat;transform:scale(1.04);animation:hmZoom 24s ease-in-out infinite alternate}
@keyframes hmZoom{to{transform:scale(1.12)}}
.hm-hero-shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,9,13,.25) 0%,rgba(7,9,13,.15) 35%,rgba(7,9,13,.85) 85%,var(--bg,#07090d) 100%)}
.hm-hero-inner{position:relative;padding:calc(56px + env(safe-area-inset-top,0px)) 20px 22px;width:100%;color:var(--text,#fff)}
.hm-brand{font-size:40px;font-weight:800;letter-spacing:.06em;line-height:1;text-shadow:0 4px 30px rgba(0,0,0,.4)}
.hm-motto{margin-top:6px;font-size:15px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:var(--accent,#f5b544)}
.hm-quote{margin:14px 0 0;font-size:15px;line-height:1.45;color:rgba(255,255,255,.86);max-width:34em}
.hm-greet{margin-top:18px;font-size:22px;font-weight:700}
.hm-now{margin-top:12px;display:flex;gap:16px;flex-wrap:wrap;padding:10px 14px;border-radius:16px;width:max-content;max-width:100%}
.hm-now-item{display:flex;align-items:center;gap:6px;font-size:15px}
.hm-clock{font-variant-numeric:tabular-nums;font-weight:700}
.hm-body{padding:16px;display:flex;flex-direction:column;gap:14px;animation:hmUp .5s ease both}
@keyframes hmUp{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
.hm-card{padding:18px}
.hm-card-title{display:flex;align-items:center;gap:8px;font-size:18px;font-weight:700;margin-bottom:10px}
.hm-small{font-size:13px}
.hm-btn{margin-top:14px;min-height:48px;display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%}
.hm-actions{display:flex;flex-direction:column;gap:0}
.hm-dates{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}
.hm-date{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.05);font-size:14px}
.hm-countdown{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.hm-cd-cell{text-align:center;padding:12px 4px;border-radius:16px;background:rgba(255,255,255,.06)}
.hm-cd-num{font-size:30px;font-weight:800;font-variant-numeric:tabular-nums}
.hm-cd-lbl{font-size:12px;color:var(--muted)}
.hm-stats2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.hm-big{font-size:40px;font-weight:800;line-height:1.05;font-variant-numeric:tabular-nums;color:var(--accent,#f5b544)}
.hm-bar{height:10px;border-radius:10px;background:rgba(255,255,255,.08);overflow:hidden;margin:14px 0 6px}
.hm-bar-fill{height:100%;border-radius:10px;background:linear-gradient(90deg,var(--accent,#f5b544),var(--accent-2,#5ac8fa));transition:width 1s linear}
.hm-today-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px}
.hm-ring{position:relative;width:64px;height:64px;flex:none}
.hm-ring-lbl{position:absolute;inset:0;display:grid;place-items:center;font-weight:700;font-size:14px}
.hm-tasks{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.hm-task{display:flex;gap:12px;align-items:center;padding:12px;border-radius:16px;background:rgba(255,255,255,.05);color:inherit;text-decoration:none;min-height:48px}
.hm-task.is-now{background:linear-gradient(135deg,rgba(245,181,68,.22),rgba(90,200,250,.12));box-shadow:inset 0 0 0 1px rgba(245,181,68,.45)}
.hm-task-time{font-weight:700;font-variant-numeric:tabular-nums;min-width:48px}
.hm-task-title{font-weight:600}
.hm-task-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.hm-now-chip{--chip:var(--accent,#f5b544)}
.hm-members{display:flex;gap:18px;flex-wrap:wrap}
.hm-member{display:flex;flex-direction:column;align-items:center;gap:6px}
.hm-member-name{font-size:13px;color:var(--muted)}
.hm-links{display:grid;grid-template-columns:1fr;gap:10px}
.hm-link{display:flex;align-items:center;gap:12px;padding:16px;color:inherit;text-decoration:none;min-height:56px}
.hm-link span{flex:1;font-weight:600}
@media (prefers-reduced-motion:reduce){.hm-hero-bg{animation:none}.hm-body{animation:none}}
`;
  document.head.appendChild(s);
}
