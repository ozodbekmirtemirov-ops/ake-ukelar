// TRIPS HISTORY — список поездок и подробности поездки (#/trips, #/trips/:id)
import * as api from '../api.js';
import { state, on, setActiveTrip } from '../store.js';
import { h, toast, emptyState, STATUSES, CATEGORIES } from '../ui.js';
import { icon } from '../icons.js';
import {
  ensureGalleryStyles, lazyPhotoLoader, signedUrl, bgUrl, tripDayList, fmtDay, weekday, plural, todayIn,
} from './photos.js';

let stylesDone = false;
function ensureStyles() {
  ensureGalleryStyles();
  if (stylesDone) return; stylesDone = true;
  document.head.appendChild(h('style', { id: 'tr-styles' }, `
.tr-head{padding:calc(env(safe-area-inset-top,0px) + 34px) 4px 14px}
.tr-list{display:flex;flex-direction:column;gap:16px}
.tr-card{display:block;width:100%;padding:0;border:1px solid rgba(255,255,255,.1);border-radius:24px;overflow:hidden;background:rgba(22,26,34,.6);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);color:inherit;text-align:left;cursor:pointer;transition:transform .2s}
.tr-card:active{transform:scale(.985)}
.tr-cover{position:relative;height:170px;background:#121720;overflow:hidden}
.tr-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .6s}
.tr-cover.ph-loaded img{opacity:1}
.tr-cover::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,transparent 35%,rgba(7,9,13,.85))}
.tr-badge{position:absolute;top:12px;left:12px;z-index:1;padding:5px 10px;border-radius:999px;font-size:12px;font-weight:700;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.tr-badge.active{background:rgba(52,199,89,.9);color:#04150a}
.tr-badge.archived{background:rgba(255,255,255,.18);color:#fff}
.tr-cover-title{position:absolute;left:16px;right:16px;bottom:12px;z-index:1;font-size:23px;font-weight:800;letter-spacing:-.01em}
.tr-body{padding:14px 16px 16px}
.tr-dates{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
.tr-date small{display:block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted,#aaa)}
.tr-date b{font-size:15px}
.tr-stats{display:flex;gap:8px;flex-wrap:wrap}
.tr-stat{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:12px;background:rgba(255,255,255,.07);font-size:13px}
.tr-desc{color:var(--muted,#aaa);font-size:14px;line-height:1.4;margin-top:10px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tr-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:4px 0 18px}
.tr-sum{padding:14px 10px;border-radius:20px;background:rgba(22,26,34,.6);border:1px solid rgba(255,255,255,.08);text-align:center}
.tr-sum b{display:block;font-size:24px;font-weight:800}
.tr-sum span{font-size:12px;color:var(--muted,#aaa)}
.tr-actions{display:flex;gap:10px;margin-bottom:22px}
.tr-actions>*{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.tr-day{border-radius:20px;background:rgba(22,26,34,.6);border:1px solid rgba(255,255,255,.08);margin-bottom:10px;overflow:hidden}
.tr-day summary{list-style:none;display:flex;align-items:center;gap:12px;padding:14px 16px;cursor:pointer}
.tr-day summary::-webkit-details-marker{display:none}
.tr-day-num{flex:none;width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:rgba(245,181,68,.14);color:var(--accent,#f5b544);font-weight:800;font-size:16px}
.tr-day-main{flex:1;min-width:0}
.tr-day-main b{display:block;font-size:16px}
.tr-day-main span{font-size:13px;color:var(--muted,#aaa)}
.tr-mini{width:46px;height:6px;border-radius:6px;background:rgba(255,255,255,.1);overflow:hidden;flex:none}
.tr-mini i{display:block;height:100%;background:var(--ok,#34c759)}
.tr-chev{transition:transform .25s;opacity:.6}
.tr-day[open] .tr-chev{transform:rotate(90deg)}
.tr-day-body{padding:0 16px 16px}
.tr-hour{display:flex;gap:12px;align-items:flex-start;padding:9px 0;border-top:1px solid rgba(255,255,255,.06)}
.tr-hour time{flex:none;width:46px;font-variant-numeric:tabular-nums;font-weight:700;color:var(--muted,#aaa)}
.tr-hour-main{flex:1;min-width:0;font-size:15px}
.tr-hour-main small{display:block;color:var(--muted,#aaa);font-size:12px;margin-top:2px}
.tr-status{flex:none;font-size:11px;font-weight:700;padding:4px 8px;border-radius:8px;white-space:nowrap}
.tr-strip{display:flex;gap:8px;overflow-x:auto;margin-top:12px;scrollbar-width:none}
.tr-strip::-webkit-scrollbar{display:none}
.tr-strip-item{flex:none;width:86px;height:86px;border-radius:14px;overflow:hidden;background:rgba(255,255,255,.06);position:relative;display:block}
.tr-strip-item img{width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .4s}
.tr-strip-item.ph-loaded img{opacity:1}
.tr-mem{margin-top:12px;padding:12px 14px;border-radius:14px;background:rgba(245,181,68,.08);border-left:3px solid var(--accent,#f5b544);font-size:14px;line-height:1.45;white-space:pre-wrap}
.tr-mem b{display:block;margin-bottom:2px}
.tr-back{display:inline-flex;align-items:center;gap:4px;color:#fff;background:rgba(0,0,0,.35);border:0;border-radius:999px;padding:7px 12px 7px 8px;font-size:14px;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);cursor:pointer;margin-bottom:12px}
`));
}

function tripRange(trip) {
  const days = tripDayList(trip);
  return { days, first: days[0], last: days[days.length - 1] };
}

function statusInfo(key) {
  const s = (STATUSES && STATUSES[key]) || {};
  const fallback = { planned: 'Запланировано', in_progress: 'Выполняется', done: 'Выполнено', missed: 'Не выполнено', cancelled: 'Отменено' };
  return { label: s.label || fallback[key] || key, color: s.color || '#8e8e93' };
}

function computeStats(tasks) {
  const planned = tasks.filter((t) => t.title && t.status !== 'cancelled');
  const done = planned.filter((t) => t.status === 'done').length;
  return { planned: planned.length, done, pct: planned.length ? Math.round((done / planned.length) * 100) : 0 };
}

export async function mount(root, params = {}) {
  ensureStyles();
  const id = params.id || params.tripId || (Array.isArray(params) ? params[0] : null);
  return id ? mountDetail(root, id) : mountList(root);
}

/* ---------------- list ---------------- */
async function mountList(root) {
  const loader = lazyPhotoLoader();
  let disposed = false, timer = null;
  root.replaceChildren(h('div', { class: 'ph-spin' }));

  async function load() {
    try {
      const trips = (await api.listTrips()) || [];
      const extra = await Promise.all(trips.map((t) => api.listPhotos(t.id).catch(() => [])));
      if (disposed) return;
      render(trips, extra);
    } catch (e) {
      if (disposed) return;
      root.replaceChildren(emptyState({ icon: 'alert-circle', title: 'Не удалось загрузить поездки', text: e.message || String(e), action: { label: 'Повторить', onClick: load } }));
    }
  }

  function render(trips, photoLists) {
    loader.disconnect();
    const items = trips
      .map((t, i) => ({ t, photos: photoLists[i] || [] }))
      .sort((a, b) => (a.t.status === 'active' ? -1 : 0) - (b.t.status === 'active' ? -1 : 0) || String(b.t.arrival_at).localeCompare(String(a.t.arrival_at)));

    root.replaceChildren(
      h('div', { class: 'tr-head' },
        h('div', { class: 'ph-kicker' }, 'TRIPS HISTORY'),
        h('div', { class: 'ph-title' }, 'История поездок'),
        h('div', { class: 'muted', style: 'font-size:15px' }, 'Каждая встреча сохраняется навсегда: дни, планы и фотографии.'),
      ),
      items.length
        ? h('div', { class: 'tr-list' }, items.map(({ t, photos }) => card(t, photos)))
        : emptyState({ icon: 'map', title: 'Поездок пока нет', text: 'Создайте первую поездку в настройках — укажите даты приезда и отъезда.', action: { label: 'Открыть настройки', onClick: () => (location.hash = '#/settings') } }),
      h('div', { style: 'height:110px' }),
    );
  }

  function card(t, photos) {
    const { days, first, last } = tripRange(t);
    const isActive = state.trip?.id === t.id || t.status === 'active';
    const img = h('img', { alt: '', decoding: 'async' });
    const cover = h('div', { class: 'tr-cover' }, img,
      h('span', { class: 'tr-badge ' + (t.status === 'archived' ? 'archived' : 'active') }, t.status === 'archived' ? 'Архив' : (state.trip?.id === t.id ? 'Активная' : 'Активная')),
      h('div', { class: 'tr-cover-title' }, t.title || 'Поездка'),
    );
    const path = t.cover_path || photos[photos.length - 1]?.storage_path;
    if (path) loader.watch(img, path);
    else { img.onload = () => cover.classList.add('ph-loaded'); img.src = bgUrl('trip'); }
    return h('button', { class: 'tr-card', onClick: () => (location.hash = `#/trips/${t.id}`), 'aria-label': t.title || 'Поездка', 'data-active': isActive ? '1' : '0' },
      cover,
      h('div', { class: 'tr-body' },
        h('div', { class: 'tr-dates' },
          h('div', { class: 'tr-date' }, h('small', null, 'Приезд'), h('b', null, first ? fmtDay(first, true) : '—')),
          h('div', { class: 'tr-date' }, h('small', null, 'Отъезд'), h('b', null, last ? fmtDay(last, true) : '—')),
        ),
        h('div', { class: 'tr-stats' },
          h('span', { class: 'tr-stat' }, icon('calendar', 14), `${days.length} ${plural(days.length, 'день', 'дня', 'дней')}`),
          h('span', { class: 'tr-stat' }, icon('image', 14), `${photos.length} фото`),
        ),
        t.description ? h('div', { class: 'tr-desc' }, t.description) : null,
      ),
    );
  }

  const off = on('change', (ev) => {
    if (ev && ['trips', 'photos'].includes(ev.table)) { clearTimeout(timer); timer = setTimeout(load, 300); }
  });
  const offTrips = on('trips', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
  await load();
  return () => { disposed = true; clearTimeout(timer); off?.(); offTrips?.(); loader.disconnect(); };
}

/* ---------------- detail ---------------- */
async function mountDetail(root, id) {
  const loader = lazyPhotoLoader();
  let disposed = false, timer = null;
  root.replaceChildren(h('div', { class: 'ph-spin' }));

  async function load() {
    try {
      const [trip, tasks, photos, memories] = await Promise.all([
        api.getTrip(id), api.getTripTasks(id), api.listPhotos(id), api.getMemories(id),
      ]);
      if (disposed) return;
      if (!trip) throw new Error('Поездка не найдена');
      render(trip, tasks || [], photos || [], memories || []);
    } catch (e) {
      if (disposed) return;
      root.replaceChildren(
        h('button', { class: 'tr-back', style: 'margin-top:calc(env(safe-area-inset-top,0px) + 20px)', onClick: () => (location.hash = '#/trips') }, icon('chevron-left', 18), 'Все поездки'),
        emptyState({ icon: 'alert-circle', title: 'Не удалось открыть поездку', text: e.message || String(e), action: { label: 'Повторить', onClick: load } }),
      );
    }
  }

  function render(trip, tasks, photos, memories) {
    loader.disconnect();
    const { days, first, last } = tripRange(trip);
    const zone = trip.timezone || 'Asia/Almaty';
    const today = todayIn(zone);
    const stats = computeStats(tasks);
    const isActive = state.trip?.id === trip.id;

    const img = h('img', { alt: '' });
    const cover = h('div', { class: 'ph-cover' }, img,
      h('div', { class: 'ph-cover-body' },
        h('button', { class: 'tr-back', onClick: () => (location.hash = '#/trips') }, icon('chevron-left', 18), 'Все поездки'),
        h('div', { class: 'ph-kicker' }, trip.status === 'archived' ? 'АРХИВ ПОЕЗДКИ' : 'ПОЕЗДКА'),
        h('div', { class: 'ph-title' }, trip.title || 'Поездка'),
        h('div', { class: 'ph-meta' },
          first ? h('span', { class: 'ph-pill' }, icon('calendar', 15), `${fmtDay(first)} — ${fmtDay(last, true)}`) : null,
          h('span', { class: 'ph-pill' }, icon('image', 15), `${photos.length} фото`),
        ),
        trip.description ? h('div', { style: 'margin-top:10px;color:rgba(255,255,255,.78);font-size:15px;line-height:1.4' }, trip.description) : null,
      ),
    );
    img.onload = () => cover.classList.add('ph-loaded');
    const cpath = trip.cover_path || photos[photos.length - 1]?.storage_path;
    if (cpath) signedUrl(cpath).then((u) => { img.src = u || bgUrl('trip'); }); else img.src = bgUrl('trip');

    const tasksByDate = new Map(), photosByDate = new Map();
    tasks.forEach((t) => { if (!tasksByDate.has(t.date)) tasksByDate.set(t.date, []); tasksByDate.get(t.date).push(t); });
    photos.forEach((p) => { if (!photosByDate.has(p.date)) photosByDate.set(p.date, []); photosByDate.get(p.date).push(p); });
    const memByDate = new Map(memories.map((m) => [m.date, m]));

    const actions = h('div', { class: 'tr-actions' },
      h('button', { class: 'btn btn-ghost', onClick: () => (location.hash = `#/photos/${trip.id}`) }, icon('image', 18), 'Галерея'),
      isActive
        ? h('button', { class: 'btn btn-ghost', disabled: true }, icon('check', 18), 'Активная')
        : h('button', { class: 'btn btn-primary', onClick: async (e) => {
            const b = e.currentTarget; b.disabled = true;
            try { await setActiveTrip(trip.id); toast('Поездка сделана активной', { type: 'success' }); location.hash = '#/home'; }
            catch (err) { toast(err.message || 'Не удалось', { type: 'error' }); b.disabled = false; }
          } }, icon('star', 18), 'Сделать активной'),
    );

    root.replaceChildren(
      cover,
      h('div', { class: 'tr-summary' },
        h('div', { class: 'tr-sum' }, h('b', null, String(days.length)), h('span', null, plural(days.length, 'день', 'дня', 'дней'))),
        h('div', { class: 'tr-sum' }, h('b', null, String(stats.planned)), h('span', null, 'часов в плане')),
        h('div', { class: 'tr-sum' }, h('b', { style: 'color:var(--ok,#34c759)' }, `${stats.pct}%`), h('span', null, 'выполнено')),
      ),
      actions,
      h('div', { class: 'section-title', style: 'margin:0 0 10px' }, 'Дни поездки'),
      days.length ? h('div', null, days.map((d, i) => dayBlock(d, i + 1, tasksByDate.get(d) || [], photosByDate.get(d) || [], memByDate.get(d), d === today, trip.id))) :
        emptyState({ icon: 'calendar', title: 'Даты не заданы', text: 'Укажите даты поездки в настройках.' }),
      h('div', { style: 'height:110px' }),
    );
  }

  function dayBlock(date, n, tasks, photos, mem, isToday, tripId) {
    const filled = tasks.filter((t) => t.title).sort((a, b) => a.hour - b.hour);
    const st = computeStats(filled);
    const body = h('div', { class: 'tr-day-body' });
    let built = false;
    const details = h('details', { class: 'tr-day', open: isToday || undefined },
      h('summary', null,
        h('div', { class: 'tr-day-num' }, String(n)),
        h('div', { class: 'tr-day-main' },
          h('b', null, mem?.title || `${fmtDay(date)}${isToday ? ' · сегодня' : ''}`),
          h('span', null, `${weekday(date)} · ${mem?.title ? fmtDay(date) + ' · ' : ''}${filled.length} ${plural(filled.length, 'час', 'часа', 'часов')} · ${photos.length} фото`),
        ),
        filled.length ? h('div', { class: 'tr-mini', title: `${st.pct}%` }, h('i', { style: `width:${st.pct}%` })) : null,
        h('span', { class: 'tr-chev' }, icon('chevron-right', 18)),
      ),
      body,
    );
    const build = () => {
      if (built) return; built = true;
      body.append(
        filled.length
          ? h('div', null, filled.map((t) => {
              const s = statusInfo(t.status);
              const cat = CATEGORIES && CATEGORIES[t.category];
              return h('div', { class: 'tr-hour' },
                h('time', null, `${String(t.hour).padStart(2, '0')}:00`),
                h('div', { class: 'tr-hour-main' }, t.title,
                  (t.description || cat) ? h('small', null, [cat?.label, t.description].filter(Boolean).join(' · ')) : null,
                  t.skip_reason ? h('small', null, `Причина: ${t.skip_reason}`) : null),
                h('span', { class: 'tr-status', style: `background:${s.color}22;color:${s.color}` }, s.label),
              );
            }))
          : h('div', { class: 'muted', style: 'font-size:14px;padding:6px 0' }, 'На этот день не было почасового плана.'),
        photos.length
          ? h('div', { class: 'tr-strip' }, photos.map((p) => {
              const im = h('img', { alt: p.caption || '' });
              const a = h('a', { class: 'tr-strip-item', href: `#/photos/${tripId}` }, im);
              loader.watch(im, p.storage_path);
              return a;
            }))
          : null,
        mem && (mem.title || mem.description) ? h('div', { class: 'tr-mem' }, mem.title ? h('b', null, mem.title) : null, mem.description || '') : null,
      );
    };
    if (isToday) build();
    details.addEventListener('toggle', () => { if (details.open) build(); });
    return details;
  }

  const off = on('change', (ev) => {
    if (!ev || !['trips', 'hourly_tasks', 'photos', 'day_memories'].includes(ev.table)) return;
    const tid = ev.table === 'trips' ? (ev.new?.id || ev.old?.id) : (ev.new?.trip_id || ev.old?.trip_id);
    if (tid && tid !== id) return;
    clearTimeout(timer); timer = setTimeout(load, 300);
  });
  const offTrip = on('trip', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
  await load();
  return () => { disposed = true; clearTimeout(timer); off?.(); offTrip?.(); loader.disconnect(); };
}
