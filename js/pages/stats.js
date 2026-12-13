// STATISTICS — общая статистика трёх братьев по общему расписанию.
// Считаем только план и ручные отметки. Никакой слежки за телефоном.
import { h, emptyState, spinner, heroBackground, progressRing, STATUSES, avatar as avatarFn } from '../ui.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import * as api from '../api.js';
import { tripDays, formatDateRu, weekdayRu, zonedToUtc } from '../time.js';
import * as config from '../../config.js';

const HOUR = 3600_000;

injectStyles();

export async function mount(root, params = {}) {
  let alive = true;
  let mode = 'trip';          // 'trip' | 'day'
  let selectedDate = null;
  let data = null;            // { trip, days, perDay, total, checkins }
  let reloadTimer = null;

  root.classList.add('stats-page');
  root.append(spinnerBlock());

  async function load() {
    const trip = store.state.trip;
    if (!trip) { data = null; render(); return; }
    try {
      const [tasks, checkins] = await Promise.all([
        api.getTripTasks(trip.id),
        api.getTripCheckins ? api.getTripCheckins(trip.id) : Promise.resolve([]),
      ]);
      if (!alive) return;
      data = compute(trip, tasks || [], checkins || []);
      if (!selectedDate || !data.days.includes(selectedDate)) selectedDate = data.todayInTrip || data.days[0];
      render();
    } catch (e) {
      if (!alive) return;
      root.replaceChildren(header(), h('div', { class: 'card glass stats-error' }, e.message || 'Не удалось загрузить статистику'));
    }
  }

  function scheduleReload() {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(load, 400);
  }

  function header() {
    const bg = config.BACKGROUNDS?.stats || 'assets/bg/stats.jpg';
    return h('header', { class: 'hero hero-compact' },
      heroBackground(bg),
      h('div', { class: 'hero-content' },
        h('div', { class: 'eyebrow' }, 'STATISTICS'),
        h('h1', {}, 'Статистика'),
        h('p', { class: 'muted' }, store.state.trip ? store.state.trip.title : 'Наше общее время')));
  }

  function render() {
    if (!alive) return;
    if (!data) {
      root.replaceChildren(header(), emptyState({
        icon: 'bar-chart-3',
        title: 'Пока нет активной поездки',
        text: 'Укажите даты поездки в настройках — и здесь появится статистика.',
        action: h('a', { class: 'btn btn-primary', href: '#/settings' }, 'Указать даты'),
      }));
      return;
    }
    const seg = h('div', { class: 'seg' },
      segBtn('trip', 'Вся поездка'), segBtn('day', 'По дням'));
    root.replaceChildren(
      header(),
      seg,
      mode === 'trip' ? tripView() : dayView(),
      h('p', { class: 'stats-note muted' }, icon('info', 16),
        ' Это статистика плана и ручных отметок, а не слежка за телефоном. ',
        'Общая для всех троих — расписание у вас одно.'),
    );
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('stats-animate')));
  }

  function segBtn(key, label) {
    return h('button', {
      class: 'seg-btn' + (mode === key ? ' active' : ''),
      onClick: () => { mode = key; root.classList.remove('stats-animate'); render(); },
    }, label);
  }

  // ---------- вся поездка ----------
  function tripView() {
    const t = data.total;
    const best = data.best;
    return h('div', { class: 'stats-stack' },
      h('section', { class: 'card glass stats-hero-card' },
        h('div', { class: 'stats-ring' }, progressRing(t.percent ?? 0, 132, 12),
          h('div', { class: 'stats-ring-label' },
            h('strong', {}, t.percent == null ? '—' : `${t.percent}%`),
            h('span', { class: 'muted' }, 'выполнение'))),
        h('div', { class: 'stats-hero-text' },
          h('div', { class: 'section-title' }, 'Продуктивность за всю поездку'),
          h('p', { class: 'muted' }, t.percent == null
            ? 'Как только пройдут первые запланированные часы, здесь появится процент.'
            : `Выполнено ${plural(t.done, 'час', 'часа', 'часов')} из ${t.evaluated} прошедших запланированных.`))),
      numbersGrid(t),
      h('section', { class: 'card glass' },
        h('div', { class: 'section-title' }, 'Распределение всех часов поездки'),
        donut(t)),
      h('section', { class: 'card glass' },
        h('div', { class: 'section-title' }, 'Продуктивность по дням'),
        barChart(data.perDay)),
      h('section', { class: 'card glass' },
        h('div', { class: 'section-title' }, 'Неделя'),
        h('p', { class: 'muted small' }, 'Последние 7 дней поездки'),
        lineChart(data.week)),
      best ? h('section', { class: 'card glass stats-best' },
        icon('sparkles', 26),
        h('div', {},
          h('div', { class: 'section-title' }, 'Лучший день'),
          h('p', {}, `${formatDateRu(best.date)}, ${weekdayRu(best.date)} — ${best.percent}%`),
          h('p', { class: 'muted small' }, `Выполнено ${plural(best.done, 'час', 'часа', 'часов')}`))) : null,
      checkinsCard(),
    );
  }

  function checkinsCard() {
    const c = data.checkins;
    const rows = [...c.byUser.entries()];
    return h('section', { class: 'card glass' },
      h('div', { class: 'section-title' }, 'Отметки «Чем ты занимался?»'),
      h('p', { class: 'muted small' }, 'Это то, что каждый отметил сам. Сайт не знает, чем вы заняты на самом деле.'),
      h('div', { class: 'stats-mini-grid' },
        mini('Всего отметок', c.total, 'var(--accent-2)'),
        mini('«Зря потрачено»', c.wasted, 'var(--warn)')),
      rows.length ? h('div', { class: 'list' }, rows.map(([uid, v]) =>
        h('div', { class: 'row' },
          safeAvatar(uid),
          h('span', { class: 'grow' }, store.memberName(uid)),
          h('span', { class: 'muted small' }, `${v.total} отм. · ${v.wasted} зря`)))) : null);
  }

  // ---------- по дням ----------
  function dayView() {
    const chips = h('div', { class: 'stats-day-chips' }, data.days.map((d, i) =>
      h('button', {
        class: 'chip' + (d === selectedDate ? ' active' : ''),
        onClick: () => { selectedDate = d; root.classList.remove('stats-animate'); render(); },
      }, h('span', { class: 'small muted' }, `День ${i + 1}`), h('span', {}, formatDateRu(d)))));
    const day = data.perDay.find((p) => p.date === selectedDate) || data.perDay[0];
    queueMicrotask(() => chips.querySelector('.active')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
    return h('div', { class: 'stats-stack' },
      chips,
      h('section', { class: 'card glass stats-hero-card' },
        h('div', { class: 'stats-ring' }, progressRing(day.percent ?? 0, 120, 11),
          h('div', { class: 'stats-ring-label' },
            h('strong', {}, day.percent == null ? '—' : `${day.percent}%`),
            h('span', { class: 'muted' }, 'за день'))),
        h('div', { class: 'stats-hero-text' },
          h('div', { class: 'section-title' }, `${formatDateRu(day.date)}, ${weekdayRu(day.date)}`),
          h('p', { class: 'muted' }, `Продуктивность за день — ${day.percent == null ? 'ещё не оценена' : day.percent + '%'}`),
          h('a', { class: 'btn btn-ghost btn-sm', href: `#/schedule?date=${day.date}` }, icon('calendar-clock', 16), ' Открыть расписание'))),
      numbersGrid(day),
      h('section', { class: 'card glass' },
        h('div', { class: 'section-title' }, 'Часы дня'),
        hourStrip(day)),
    );
  }

  function numbersGrid(t) {
    return h('div', { class: 'stats-grid' },
      stat('Запланировано', t.planned, 'calendar', 'var(--accent-2)'),
      stat('Выполнено', t.done, 'check-circle', 'var(--ok)'),
      stat('Не выполнено', t.missed, 'x-circle', 'var(--bad)'),
      stat('Не отмечено', t.unmarked, 'info', 'var(--warn)'),
      stat('Не запланировано', t.unplanned, 'clock', 'var(--muted)'),
      stat('Отменено', t.cancelled, 'x-circle', 'rgba(255,255,255,.4)'));
  }

  const offs = [
    store.on('change', (e) => {
      if (['hourly_tasks', 'hour_checkins', 'trips', 'daily_plans'].includes(e?.table)) scheduleReload();
    }),
    store.on('trip', () => { selectedDate = null; scheduleReload(); }),
  ];
  const tick = setInterval(scheduleReload, 5 * 60_000); // прошедшие часы меняют процент

  await load();

  return () => {
    alive = false;
    clearTimeout(reloadTimer);
    clearInterval(tick);
    offs.forEach((off) => typeof off === 'function' && off());
  };
}

// ================= вычисления =================
export function compute(trip, tasks, checkins, now = Date.now()) {
  const tz = trip.timezone || config.DEFAULT_TZ || 'Asia/Almaty';
  const days = tripDays(trip);
  const arrival = new Date(trip.arrival_at).getTime();
  const departure = new Date(trip.departure_at).getTime();
  const byDate = new Map();
  for (const t of tasks) {
    if (!byDate.has(t.date)) byDate.set(t.date, new Map());
    byDate.get(t.date).set(t.hour, t);
  }

  const perDay = days.map((date) => {
    const d = { date, planned: 0, done: 0, missed: 0, unmarked: 0, upcoming: 0, cancelled: 0, unplanned: 0, inTrip: 0, evaluated: 0, percent: null, hours: [] };
    const map = byDate.get(date) || new Map();
    for (let hour = 0; hour < 24; hour++) {
      const start = zonedToUtc(date, hour, 0, tz).getTime();
      const end = start + HOUR;
      const within = end > arrival && start < departure;
      const task = map.get(hour);
      const past = end <= now;
      let kind = 'out';
      if (task && task.status !== 'cancelled') {
        d.planned++;
        if (task.status === 'done') { d.done++; kind = 'done'; }
        else if (task.status === 'missed') { d.missed++; kind = 'missed'; }
        else if (past) { d.unmarked++; kind = 'unmarked'; }
        else { d.upcoming++; kind = task.status === 'in_progress' ? 'in_progress' : 'planned'; }
        if (past || task.status === 'done' || task.status === 'missed') d.evaluated++;
      } else if (task && task.status === 'cancelled') {
        d.cancelled++;
        if (within) d.unplanned++;
        kind = 'cancelled';
      } else if (within) {
        d.unplanned++;
        kind = 'empty';
      }
      if (within) d.inTrip++;
      d.hours.push({ hour, kind, title: task?.title || '' });
    }
    // процент = выполнено / (запланированные, чьё время прошло или уже отмечены)
    d.percent = d.evaluated ? Math.round((d.done / d.evaluated) * 100) : null;
    return d;
  });

  const total = perDay.reduce((a, d) => {
    for (const k of ['planned', 'done', 'missed', 'unmarked', 'upcoming', 'cancelled', 'unplanned', 'inTrip', 'evaluated']) a[k] += d[k];
    return a;
  }, { planned: 0, done: 0, missed: 0, unmarked: 0, upcoming: 0, cancelled: 0, unplanned: 0, inTrip: 0, evaluated: 0 });
  total.percent = total.evaluated ? Math.round((total.done / total.evaluated) * 100) : null;

  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
  const todayInTrip = days.includes(todayStr) ? todayStr : null;

  // неделя: 7 дней до сегодняшнего (или последние 7 дней поездки)
  let endIdx = todayInTrip ? days.indexOf(todayInTrip) : (now > departure ? days.length - 1 : Math.min(6, days.length - 1));
  const week = perDay.slice(Math.max(0, endIdx - 6), endIdx + 1);

  const candidates = perDay.filter((d) => d.percent != null && d.done > 0);
  const best = candidates.sort((a, b) => b.percent - a.percent || b.done - a.done)[0] || null;

  const byUser = new Map();
  let wasted = 0;
  for (const c of checkins) {
    if (!byUser.has(c.user_id)) byUser.set(c.user_id, { total: 0, wasted: 0 });
    const u = byUser.get(c.user_id);
    u.total++;
    if (c.wasted) { u.wasted++; wasted++; }
  }

  return { trip, days, perDay, total, week, best, todayInTrip, checkins: { total: checkins.length, wasted, byUser } };
}

// ================= графики (SVG) =================
const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  kids.flat().forEach((k) => k && el.append(typeof k === 'string' ? document.createTextNode(k) : k));
  return el;
}

function barChart(perDay) {
  if (!perDay.length) return h('p', { class: 'muted' }, 'Нет дней');
  const W = Math.max(320, perDay.length * 44), H = 190, top = 22, bottom = 36, barW = 24;
  const step = W / perDay.length;
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart-bars', role: 'img', 'aria-label': 'Продуктивность по дням' },
    svg('defs', {}, svg('linearGradient', { id: 'barGrad', x1: 0, y1: 0, x2: 0, y2: 1 },
      svg('stop', { offset: '0%', 'stop-color': '#f5b544' }), svg('stop', { offset: '100%', 'stop-color': '#f07b3f' }))),
    [0, 50, 100].map((p) => {
      const y = top + (H - top - bottom) * (1 - p / 100);
      return svg('g', {}, svg('line', { x1: 0, x2: W, y1: y, y2: y, class: 'grid-line' }));
    }),
    perDay.map((d, i) => {
      const x = i * step + (step - barW) / 2;
      const full = H - top - bottom;
      const val = d.percent ?? 0;
      const hgt = Math.max(d.percent == null ? 0 : 3, full * val / 100);
      const y = top + full - hgt;
      return svg('g', { class: 'bar-g', style: `--d:${i * 40}ms` },
        svg('rect', { x, y: top, width: barW, height: full, rx: 8, class: 'bar-track' }),
        svg('rect', { x, y, width: barW, height: hgt, rx: 8, fill: 'url(#barGrad)', class: 'bar', style: `transform-origin:${x + barW / 2}px ${top + full}px` }),
        svg('text', { x: x + barW / 2, y: y - 6, class: 'bar-val', 'text-anchor': 'middle' }, d.percent == null ? '' : `${d.percent}`),
        svg('text', { x: x + barW / 2, y: H - 18, class: 'bar-lbl', 'text-anchor': 'middle' }, `Д${i + 1}`),
        svg('text', { x: x + barW / 2, y: H - 5, class: 'bar-lbl2', 'text-anchor': 'middle' }, d.date.slice(8) + '.' + d.date.slice(5, 7)));
    }));
  return h('div', { class: 'chart-scroll' }, chart);
}

function lineChart(week) {
  if (!week.length) return h('p', { class: 'muted' }, 'Нет данных');
  const W = 340, H = 170, pad = 26, bottom = 30;
  const n = week.length;
  const xs = (i) => pad + (n === 1 ? (W - 2 * pad) / 2 : i * (W - 2 * pad) / (n - 1));
  const ys = (p) => 14 + (H - 14 - bottom) * (1 - p / 100);
  const pts = week.map((d, i) => [xs(i), ys(d.percent ?? 0), d]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1][0]},${H - bottom} L${pts[0][0]},${H - bottom} Z`;
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-line', role: 'img', 'aria-label': 'Недельная продуктивность' },
    svg('defs', {}, svg('linearGradient', { id: 'lineGrad', x1: 0, y1: 0, x2: 0, y2: 1 },
      svg('stop', { offset: '0%', 'stop-color': '#5ac8fa', 'stop-opacity': '.45' }),
      svg('stop', { offset: '100%', 'stop-color': '#5ac8fa', 'stop-opacity': '0' }))),
    [0, 50, 100].map((p) => svg('line', { x1: pad, x2: W - pad, y1: ys(p), y2: ys(p), class: 'grid-line' })),
    svg('path', { d: area, fill: 'url(#lineGrad)', class: 'line-area' }),
    svg('path', { d: line, class: 'line-path', pathLength: 1 }),
    pts.map(([x, y, d]) => svg('g', {},
      svg('circle', { cx: x, cy: y, r: 4.5, class: 'line-dot' + (d.percent == null ? ' empty' : '') }),
      svg('text', { x, y: H - 10, 'text-anchor': 'middle', class: 'bar-lbl' }, weekdayRu(d.date).slice(0, 2)))));
}

function donut(t) {
  const parts = [
    ['Выполнено', t.done, '#34c759'],
    ['Не выполнено', t.missed, '#ff453a'],
    ['Не отмечено', t.unmarked, '#ff9f0a'],
    ['Впереди по плану', t.upcoming, '#5ac8fa'],
    ['Не запланировано', t.unplanned, 'rgba(255,255,255,.22)'],
  ];
  const sum = parts.reduce((a, p) => a + p[1], 0) || 1;
  const R = 54, C = 2 * Math.PI * R;
  let acc = 0;
  const ring = svg('svg', { viewBox: '0 0 140 140', class: 'chart-donut' },
    svg('circle', { cx: 70, cy: 70, r: R, class: 'donut-track' }),
    parts.filter((p) => p[1] > 0).map(([, v, c]) => {
      const len = (v / sum) * C;
      const el = svg('circle', {
        cx: 70, cy: 70, r: R, stroke: c, class: 'donut-seg',
        'stroke-dasharray': `${Math.max(0, len - 2)} ${C}`, 'stroke-dashoffset': -acc,
        transform: 'rotate(-90 70 70)',
      });
      acc += len;
      return el;
    }),
    svg('text', { x: 70, y: 68, 'text-anchor': 'middle', class: 'donut-big' }, String(t.inTrip || sum)),
    svg('text', { x: 70, y: 86, 'text-anchor': 'middle', class: 'donut-small' }, 'часов'));
  return h('div', { class: 'donut-wrap' }, ring,
    h('div', { class: 'donut-legend' }, parts.map(([l, v, c]) =>
      h('div', { class: 'legend-row' }, h('i', { style: { background: c } }), h('span', { class: 'grow' }, l), h('b', {}, String(v))))));
}

function hourStrip(day) {
  const colors = {
    done: '#34c759', missed: '#ff453a', unmarked: '#ff9f0a', planned: '#5ac8fa', in_progress: '#f5b544',
    cancelled: 'rgba(255,255,255,.18)', empty: 'rgba(255,255,255,.08)', out: 'transparent',
  };
  const names = {
    done: STATUSES?.done?.label || 'Выполнено', missed: STATUSES?.missed?.label || 'Не выполнено',
    unmarked: 'Не отмечено', planned: STATUSES?.planned?.label || 'Запланировано',
    in_progress: STATUSES?.in_progress?.label || 'Выполняется', cancelled: STATUSES?.cancelled?.label || 'Отменено',
    empty: 'Не запланировано', out: 'Вне поездки',
  };
  return h('div', { class: 'hour-strip' }, day.hours.map((x) =>
    h('div', { class: 'hour-cell' + (x.kind === 'out' ? ' out' : ''), title: `${String(x.hour).padStart(2, '0')}:00 — ${x.title || names[x.kind]}` },
      h('i', { style: { background: colors[x.kind] } }),
      h('span', {}, String(x.hour).padStart(2, '0')))));
}

// ================= мелочи =================
function stat(label, value, ic, color) {
  return h('div', { class: 'card glass stat-tile' },
    h('div', { class: 'stat-icon', style: { color } }, icon(ic, 20)),
    h('div', { class: 'stat-value' }, String(value)),
    h('div', { class: 'stat-label muted' }, label));
}
function mini(label, value, color) {
  return h('div', { class: 'stat-mini' }, h('b', { style: { color } }, String(value)), h('span', { class: 'muted small' }, label));
}
function safeAvatar(uid) {
  try { return avatarFn(uid); } catch { return h('span', { class: 'avatar' }, '•'); }
}

function spinnerBlock() {
  return h('div', { class: 'stats-loading' }, spinner());
}
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
  return `${n} ${w}`;
}

function injectStyles() {
  if (document.getElementById('stats-css')) return;
  const css = `
  .stats-page .seg{margin:14px 16px 0}
  .stats-stack{display:flex;flex-direction:column;gap:14px;padding:14px 16px 8px}
  .stats-loading{display:grid;place-items:center;min-height:50vh}
  .stats-hero-card{display:flex;gap:16px;align-items:center}
  .stats-ring{position:relative;flex:none;display:grid;place-items:center}
  .stats-ring-label{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
  .stats-ring-label strong{font-size:28px;font-weight:700;letter-spacing:-.5px}
  .stats-ring-label span{font-size:12px}
  .stats-hero-text p{margin:6px 0 10px}
  .stats-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
  .stat-tile{padding:14px 12px;display:flex;flex-direction:column;gap:4px;opacity:0;transform:translateY(8px);transition:opacity .5s ease,transform .5s ease}
  .stats-animate .stat-tile{opacity:1;transform:none}
  .stat-value{font-size:26px;font-weight:700;letter-spacing:-.5px}
  .stat-label{font-size:12px;line-height:1.2}
  .stats-mini-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0}
  .stat-mini{background:rgba(255,255,255,.05);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:2px}
  .stat-mini b{font-size:24px}
  .stats-best{display:flex;gap:14px;align-items:center;color:var(--accent)}
  .stats-best p{margin:4px 0 0;color:var(--text)}
  .stats-note{display:flex;gap:6px;align-items:flex-start;font-size:12.5px;line-height:1.4;padding:4px 20px 24px}
  .stats-note svg{flex:none;margin-top:1px}
  .small{font-size:12.5px}
  .chart-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:8px -4px 0;scrollbar-width:none}
  .chart-scroll::-webkit-scrollbar{display:none}
  .grid-line{stroke:rgba(255,255,255,.08);stroke-dasharray:3 4}
  .bar-track{fill:rgba(255,255,255,.05)}
  .bar{transform:scaleY(0);transition:transform .9s cubic-bezier(.2,.8,.2,1);transition-delay:var(--d)}
  .bar-g{--d:0ms}
  .bar-g .bar{transition-delay:inherit}
  .stats-animate .bar{transform:scaleY(1)}
  .bar-val{fill:var(--text);font-size:11px;font-weight:600;opacity:0;transition:opacity .4s .7s}
  .stats-animate .bar-val{opacity:1}
  .bar-lbl{fill:var(--muted);font-size:11px}
  .bar-lbl2{fill:rgba(255,255,255,.35);font-size:9.5px}
  .chart-line{width:100%;height:auto;margin-top:6px}
  .line-path{fill:none;stroke:#5ac8fa;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;transition:stroke-dashoffset 1.2s ease}
  .stats-animate .line-path{stroke-dashoffset:0}
  .line-area{opacity:0;transition:opacity .8s .6s}
  .stats-animate .line-area{opacity:1}
  .line-dot{fill:#0b0f15;stroke:#5ac8fa;stroke-width:2.5}
  .line-dot.empty{stroke:rgba(255,255,255,.3)}
  .donut-wrap{display:flex;gap:16px;align-items:center;margin-top:8px}
  .chart-donut{width:132px;height:132px;flex:none}
  .donut-track{fill:none;stroke:rgba(255,255,255,.06);stroke-width:16}
  .donut-seg{fill:none;stroke-width:16;stroke-linecap:butt;opacity:0;transition:opacity .8s ease}
  .stats-animate .donut-seg{opacity:1}
  .donut-big{fill:var(--text);font-size:26px;font-weight:700}
  .donut-small{fill:var(--muted);font-size:11px}
  .donut-legend{flex:1;display:flex;flex-direction:column;gap:7px;font-size:13px}
  .legend-row{display:flex;align-items:center;gap:8px}
  .legend-row i{width:10px;height:10px;border-radius:4px;flex:none}
  .grow{flex:1;min-width:0}
  .stats-day-chips{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:2px 0 4px;margin:0 -16px;padding-left:16px;padding-right:16px}
  .stats-day-chips::-webkit-scrollbar{display:none}
  .stats-day-chips .chip{display:flex;flex-direction:column;align-items:flex-start;gap:2px;flex:none;min-height:52px}
  .hour-strip{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin-top:10px}
  .hour-cell{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11px;color:var(--muted)}
  .hour-cell i{display:block;width:100%;height:26px;border-radius:9px}
  .hour-cell.out{opacity:.35}
  .stats-error{margin:16px;color:var(--bad)}
  @media (max-width:360px){.stats-grid{grid-template-columns:repeat(2,1fr)}.donut-wrap{flex-direction:column;align-items:stretch}.chart-donut{align-self:center}}
  `;
  document.head.append(Object.assign(document.createElement('style'), { id: 'stats-css', textContent: css }));
}
