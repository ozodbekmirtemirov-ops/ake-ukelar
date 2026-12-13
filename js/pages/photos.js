import { attachRotator } from '../bgrotator.js';
// OUR PHOTOS — общая галерея поездки, сгруппированная по дням.
import * as api from '../api.js';
import { state, on, tz as storeTz, memberName } from '../store.js';
import { h, toast, sheet, confirmDialog, emptyState } from '../ui.js';
import { icon } from '../icons.js';
import * as cfg from '../../config.js';

/* ---------------- shared helpers (also used by trips.js) ---------------- */

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const MAX_FILE = 15 * 1024 * 1024;
const OK_TYPES = /^image\/(jpeg|png|webp|heic|heif)$/i;

export function bgUrl(key) {
  return (cfg.BACKGROUNDS && cfg.BACKGROUNDS[key]) || `assets/bg/${key}.jpg`;
}

/** 'YYYY-MM-DD' of an ISO timestamp in a given IANA zone */
export function dateInTz(iso, zone) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d)) return String(iso).slice(0, 10);
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch { return d.toISOString().slice(0, 10); }
}

export function addDay(dateStr, n = 1) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** list of trip day strings in trip tz */
export function tripDayList(trip) {
  const zone = trip?.timezone || cfg.DEFAULT_TZ || 'Asia/Almaty';
  const a = dateInTz(trip?.arrival_at, zone);
  const b = dateInTz(trip?.departure_at, zone);
  if (!a || !b || b < a) return a ? [a] : [];
  const out = [];
  for (let d = a; d <= b && out.length < 370; d = addDay(d)) out.push(d);
  return out;
}

export function fmtDay(dateStr, withYear = false) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? ' ' + y : ''}`;
}
export function weekday(dateStr) {
  return WEEKDAYS[new Date(dateStr + 'T12:00:00Z').getUTCDay()];
}
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
export function todayIn(zone) { return dateInTz(new Date().toISOString(), zone); }

/** Lazy signed-URL loader: call watch(img, path); images get src when near viewport. */
export function lazyPhotoLoader() {
  const pending = new Map(); // path -> [img]
  let timer = null;
  const flush = async () => {
    timer = null;
    const batch = new Map(pending); pending.clear();
    if (!batch.size) return;
    try {
      const urls = await api.photoUrls([...batch.keys()]);
      for (const [path, imgs] of batch) {
        const url = urls.get(path);
        imgs.forEach((img) => {
          if (!url) { img.closest('.ph-thumb')?.classList.add('ph-broken'); return; }
          img.onload = () => img.closest('.ph-thumb, .ph-cover, .tr-cover, .tr-strip-item')?.classList.add('ph-loaded');
          img.onerror = () => img.closest('.ph-thumb')?.classList.add('ph-broken');
          img.src = url;
        });
      }
    } catch (e) { console.warn('photoUrls', e); }
  };
  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          io.unobserve(en.target);
          queue(en.target);
        });
      }, { rootMargin: '400px 0px' })
    : null;
  function queue(img) {
    const path = img.dataset.path;
    if (!path) return;
    if (!pending.has(path)) pending.set(path, []);
    pending.get(path).push(img);
    if (!timer) timer = setTimeout(flush, 40);
  }
  return {
    watch(img, path) { img.dataset.path = path; io ? io.observe(img) : queue(img); return img; },
    now(img, path) { img.dataset.path = path; queue(img); return img; },
    disconnect() { io?.disconnect(); },
  };
}

export async function signedUrl(path) {
  if (!path) return null;
  try { return (await api.photoUrls([path])).get(path) || null; } catch { return null; }
}

let stylesDone = false;
export function ensureGalleryStyles() {
  if (stylesDone) return; stylesDone = true;
  document.head.appendChild(h('style', { id: 'ph-styles' }, `
.ph-cover{position:relative;margin:calc(-1 * env(safe-area-inset-top,0px)) -16px 18px;min-height:300px;display:flex;align-items:flex-end;overflow:hidden;border-radius:0 0 30px 30px;background:#10141b}
.ph-cover-rot{position:absolute;inset:0}
.ph-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transform:scale(1.06);transition:opacity .8s ease,transform 1.6s ease}
.ph-cover.ph-loaded img{opacity:1;transform:scale(1)}
.ph-cover::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,9,13,.15) 0%,rgba(7,9,13,.25) 45%,rgba(7,9,13,.92) 100%)}
.ph-cover-body{position:relative;z-index:1;padding:calc(env(safe-area-inset-top,0px) + 70px) 22px 24px;width:100%}
.ph-kicker{font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:var(--accent,#f5b544);font-weight:700}
.ph-title{font-size:34px;line-height:1.05;font-weight:800;letter-spacing:-.02em;margin:6px 0 8px}
.ph-meta{display:flex;flex-wrap:wrap;gap:8px;color:var(--muted,rgba(235,240,245,.62));font-size:14px}
.ph-pill{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;background:rgba(255,255,255,.12);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:#fff;font-size:13px;font-weight:600}
.ph-day{margin:26px 0 8px}
.ph-day-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:10px}
.ph-day-label{font-size:12px;font-weight:800;letter-spacing:.14em;color:var(--accent,#f5b544);text-transform:uppercase}
.ph-day-title{font-size:21px;font-weight:750;letter-spacing:-.01em;margin-top:3px}
.ph-day-desc{color:var(--muted,rgba(235,240,245,.62));font-size:15px;line-height:1.45;margin:2px 0 12px;white-space:pre-wrap}
.ph-icon-btn{flex:none;width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.1);color:inherit}
.ph-icon-btn:active{transform:scale(.94)}
.ph-grid{columns:2;column-gap:10px}
@media(min-width:620px){.ph-grid{columns:3}}
.ph-thumb{break-inside:avoid;margin:0 0 10px;border-radius:18px;overflow:hidden;position:relative;background:rgba(255,255,255,.05);cursor:pointer;display:block;width:100%;padding:0;border:0;color:inherit;text-align:left}
.ph-thumb-img{position:relative;width:100%;background:linear-gradient(100deg,rgba(255,255,255,.04) 30%,rgba(255,255,255,.12) 50%,rgba(255,255,255,.04) 70%);background-size:300% 100%;animation:ph-shimmer 1.4s infinite linear}
.ph-loaded .ph-thumb-img{animation:none;background:none}
.ph-thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .45s ease}
.ph-loaded img{opacity:1}
.ph-broken .ph-thumb-img::after{content:"Не удалось загрузить";position:absolute;inset:0;display:grid;place-items:center;font-size:12px;color:var(--muted,#aaa)}
.ph-cap{padding:8px 10px 10px;font-size:13px;line-height:1.35;background:rgba(22,26,34,.7)}
.ph-cap:empty{display:none}
@keyframes ph-shimmer{from{background-position:100% 0}to{background-position:-200% 0}}
.ph-empty-day{border:1.5px dashed rgba(255,255,255,.14);border-radius:18px;padding:18px;text-align:center;color:var(--muted,#aaa);font-size:14px}
.ph-fab{position:fixed;right:18px;bottom:calc(env(safe-area-inset-bottom,0px) + 92px);z-index:30;width:60px;height:60px;border-radius:50%;border:0;display:grid;place-items:center;color:#1a1305;background:linear-gradient(145deg,#ffd27a,#f5b544 55%,#e09422);box-shadow:0 12px 30px rgba(245,181,68,.35),0 2px 0 rgba(255,255,255,.4) inset;cursor:pointer}
.ph-fab:active{transform:scale(.93)}
.ph-chips{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 8px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.ph-chips::-webkit-scrollbar{display:none}
.ph-chip{flex:none;padding:9px 13px;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;font-size:13px;line-height:1.2;text-align:center;cursor:pointer}
.ph-chip b{display:block;font-size:15px}
.ph-chip.on{background:var(--accent,#f5b544);color:#1a1305;border-color:transparent}
.ph-files{display:flex;flex-direction:column;gap:10px;margin:14px 0;max-height:40vh;overflow:auto}
.ph-file{display:flex;gap:10px;align-items:center}
.ph-file-prev{width:46px;height:46px;border-radius:12px;object-fit:cover;background:rgba(255,255,255,.08);flex:none}
.ph-file-body{flex:1;min-width:0}
.ph-file-name{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ph-bar{height:5px;border-radius:5px;background:rgba(255,255,255,.1);overflow:hidden;margin-top:6px}
.ph-bar i{display:block;height:100%;width:0;background:var(--accent,#f5b544);transition:width .3s}
.ph-file.ok .ph-bar i{background:var(--ok,#34c759);width:100%}
.ph-file.err .ph-bar i{background:var(--bad,#ff453a);width:100%}
.ph-file-msg{font-size:12px;color:var(--muted,#aaa);margin-top:4px}
.ph-file.err .ph-file-msg{color:var(--bad,#ff453a)}
.ph-label{display:block;font-size:13px;color:var(--muted,#aaa);margin:12px 0 6px}
.ph-field{width:100%;box-sizing:border-box;padding:13px 14px;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:16px}
textarea.ph-field{min-height:96px;resize:vertical}
.ph-row-btns{display:flex;gap:10px;margin-top:16px}
.ph-row-btns>*{flex:1}
.ph-viewer{position:fixed;inset:0;z-index:1000;background:#000;display:flex;flex-direction:column;touch-action:pan-y;animation:ph-fade .22s ease}
@keyframes ph-fade{from{opacity:0}to{opacity:1}}
.ph-v-top{position:absolute;top:0;left:0;right:0;z-index:2;display:flex;justify-content:space-between;align-items:center;padding:calc(env(safe-area-inset-top,0px) + 10px) 14px 10px;background:linear-gradient(180deg,rgba(0,0,0,.6),transparent);color:#fff}
.ph-v-count{font-size:14px;font-weight:600;opacity:.85}
.ph-v-stage{flex:1;position:relative;overflow:hidden}
.ph-v-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;transition:transform .28s cubic-bezier(.2,.8,.2,1),opacity .25s}
.ph-v-nav{position:absolute;top:50%;transform:translateY(-50%);z-index:2;width:44px;height:44px;border-radius:50%;border:0;background:rgba(255,255,255,.14);color:#fff;display:grid;place-items:center;backdrop-filter:blur(10px)}
.ph-v-nav.prev{left:12px}.ph-v-nav.next{right:12px}
@media(hover:none){.ph-v-nav{display:none}}
.ph-v-info{position:relative;z-index:2;padding:16px 18px calc(env(safe-area-inset-bottom,0px) + 16px);background:linear-gradient(0deg,rgba(0,0,0,.92) 40%,rgba(0,0,0,.4));color:#fff}
.ph-v-cap{font-size:18px;font-weight:700;margin-bottom:4px}
.ph-v-desc{font-size:14px;opacity:.8;line-height:1.45;white-space:pre-wrap;max-height:22vh;overflow:auto}
.ph-v-meta{display:flex;align-items:center;gap:8px;font-size:13px;opacity:.7;margin-top:10px}
.ph-v-actions{display:flex;gap:8px;margin-top:14px}
.ph-v-actions button{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 4px;border-radius:14px;border:0;background:rgba(255,255,255,.1);color:#fff;font-size:12px}
.ph-v-actions button.danger{color:#ff6b61}
.ph-spin{width:28px;height:28px;border-radius:50%;border:3px solid rgba(255,255,255,.15);border-top-color:var(--accent,#f5b544);animation:ph-rot .8s linear infinite;margin:40px auto}
@keyframes ph-rot{to{transform:rotate(360deg)}}
`));
}

/* ---------------- page ---------------- */

export async function mount(root, params = {}) {
  ensureGalleryStyles();
  const tripId = params.tripId || params.id || (Array.isArray(params) ? params[0] : null) || state.trip?.id;
  const loader = lazyPhotoLoader();
  let disposed = false;
  let trip = null, photos = [], memories = [];
  let reloadTimer = null;
  const cleanups = [];

  root.classList.add('ph-page');
  root.replaceChildren(h('div', { class: 'ph-spin' }));

  if (!tripId) {
    root.replaceChildren(
      h('div', { style: 'padding-top:calc(env(safe-area-inset-top,0px) + 40px)' },
        h('div', { class: 'ph-kicker' }, 'OUR PHOTOS'),
        h('div', { class: 'ph-title' }, 'Наши фотографии'),
        emptyState({
          icon: 'image',
          title: 'Поездка ещё не создана',
          text: 'Укажите даты приезда и отъезда в настройках — и здесь появится общая галерея по дням.',
          action: { label: 'Открыть настройки', onClick: () => (location.hash = '#/settings') },
        }),
        h('button', { class: 'btn btn-ghost', style: 'margin-top:12px;width:100%', onClick: () => (location.hash = '#/trips') }, 'История поездок'),
      ),
    );
    return () => loader.disconnect();
  }

  const zone = () => trip?.timezone || storeTz?.() || cfg.DEFAULT_TZ || 'Asia/Almaty';

  async function load() {
    try {
      const [t, p, m] = await Promise.all([
        state.trip?.id === tripId ? Promise.resolve(state.trip) : api.getTrip(tripId),
        api.listPhotos(tripId),
        api.getMemories(tripId),
      ]);
      if (disposed) return;
      trip = t; photos = p || []; memories = m || [];
      render();
    } catch (e) {
      if (disposed) return;
      root.replaceChildren(emptyState({ icon: 'alert-circle', title: 'Не удалось загрузить фото', text: e.message || String(e), action: { label: 'Повторить', onClick: load } }));
    }
  }

  function scheduleReload() {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(load, 250);
  }

  cleanups.push(on('change', (ev) => {
    if (!ev) return;
    if (['photos', 'day_memories'].includes(ev.table)) {
      const tid = ev.new?.trip_id || ev.old?.trip_id;
      if (!tid || tid === tripId) scheduleReload();
    }
    if (ev.table === 'trips' && (ev.new?.id === tripId)) scheduleReload();
  }));

  function render() {
    loader.disconnect();
    const days = tripDayList(trip);
    const dayIndex = new Map(days.map((d, i) => [d, i + 1]));
    const today = todayIn(zone());
    const byDate = new Map();
    photos.forEach((p) => { if (!byDate.has(p.date)) byDate.set(p.date, []); byDate.get(p.date).push(p); });
    const memByDate = new Map(memories.map((m) => [m.date, m]));
    const dates = new Set([...byDate.keys(), ...memByDate.keys()]);
    if (dayIndex.has(today)) dates.add(today);
    const sorted = [...dates].filter(Boolean).sort();

    root.replaceChildren(
      renderCover(days),
      sorted.length
        ? h('div', null, sorted.map((d) => renderDay(d, dayIndex.get(d), byDate.get(d) || [], memByDate.get(d))))
        : emptyState({ icon: 'camera', title: 'Пока нет фотографий', text: 'Добавьте первые фото — они сразу появятся у всех троих.', action: { label: 'Загрузить фото', onClick: pickFiles } }),
      h('div', { style: 'height:120px' }),
      h('button', { class: 'ph-fab', 'aria-label': 'Загрузить фотографии', onClick: pickFiles }, icon('plus', 28)),
    );
  }

  function renderCover(days) {
    const img = h('img', { alt: '' });
    const cover = h('div', { class: 'ph-cover' }, img,
      h('div', { class: 'ph-cover-body' },
        h('div', { class: 'ph-kicker' }, 'OUR PHOTOS'),
        h('div', { class: 'ph-title' }, trip?.title || 'Наша поездка'),
        h('div', { class: 'ph-meta' },
          days.length ? h('span', { class: 'ph-pill' }, icon('calendar', 15), `${fmtDay(days[0])} — ${fmtDay(days[days.length - 1], true)}`) : null,
          h('span', { class: 'ph-pill' }, icon('image', 15), `${photos.length} ${plural(photos.length, 'фото', 'фото', 'фото')}`),
          h('button', { class: 'ph-pill', style: 'border:0;cursor:pointer', onClick: () => (location.hash = '#/trips') }, icon('archive', 15), 'Все поездки'),
        ),
      ),
    );
    img.onload = () => cover.classList.add('ph-loaded');
    img.onerror = () => { if (!img.dataset.fallback) { img.dataset.fallback = '1'; img.src = bgUrl('photos'); } };
    const latest = photos[photos.length - 1];
    const path = trip?.cover_path || latest?.storage_path;
    const startRotator = (u) => { const rot = h('div', { class: 'ph-cover-rot' }); cover.insertBefore(rot, img.nextSibling); attachRotator(rot, u); cover.classList.add('ph-loaded'); };
    if (path) signedUrl(path).then((u) => { img.src = u || bgUrl('photos'); startRotator(u || bgUrl('photos')); });
    else { img.src = bgUrl('photos'); startRotator(bgUrl('photos')); }
    return cover;
  }

  function renderDay(date, n, list, mem) {
    const label = `${n ? `ДЕНЬ ${n} — ` : ''}${fmtDay(date).toUpperCase()}`;
    const title = mem?.title || (n ? weekday(date)[0].toUpperCase() + weekday(date).slice(1) : 'Вне дат поездки');
    return h('section', { class: 'ph-day' },
      h('div', { class: 'ph-day-head' },
        h('div', null,
          h('div', { class: 'ph-day-label' }, label),
          h('div', { class: 'ph-day-title' }, title),
        ),
        h('button', { class: 'ph-icon-btn', 'aria-label': 'Добавить воспоминание', onClick: () => editMemory(date, mem) }, icon(mem ? 'pencil' : 'book-open', 18)),
      ),
      mem?.description ? h('div', { class: 'ph-day-desc' }, mem.description) : null,
      list.length
        ? h('div', { class: 'ph-grid' }, list.map((p) => renderThumb(p)))
        : h('div', { class: 'ph-empty-day' }, 'В этот день ещё нет фотографий. ',
            h('a', { href: 'javascript:void 0', style: 'color:var(--accent,#f5b544)', onClick: () => pickFiles(date) }, 'Добавить')),
    );
  }

  function renderThumb(p) {
    const ratio = p.width && p.height ? Math.min(Math.max(p.height / p.width, 0.6), 1.6) : 1.25;
    const img = h('img', { alt: p.caption || '', decoding: 'async' });
    const btn = h('button', { class: 'ph-thumb', onClick: () => openViewer(p.id) },
      h('div', { class: 'ph-thumb-img', style: `padding-top:${(ratio * 100).toFixed(1)}%` }, img),
      h('div', { class: 'ph-cap' }, p.caption || ''),
    );
    loader.watch(img, p.storage_path);
    return btn;
  }

  /* ---------- memory editor ---------- */
  function editMemory(date, mem) {
    const t = h('input', { class: 'ph-field', placeholder: 'Например: Первый день нашей встречи', value: mem?.title || '', maxlength: 120 });
    const d = h('textarea', { class: 'ph-field', placeholder: 'Что запомнилось в этот день?' }, mem?.description || '');
    const save = h('button', { class: 'btn btn-primary' }, 'Сохранить');
    const s = sheet({
      title: mem ? 'Воспоминание дня' : 'Добавить воспоминание',
      content: h('div', null,
        h('div', { class: 'muted', style: 'font-size:14px' }, `${fmtDay(date, true)}, ${weekday(date)}`),
        h('label', { class: 'ph-label' }, 'Название дня'), t,
        h('label', { class: 'ph-label' }, 'Описание'), d,
        h('div', { class: 'ph-row-btns' }, save),
      ),
    });
    save.onclick = async () => {
      save.disabled = true; save.textContent = 'Сохраняю…';
      try {
        await api.upsertMemory({ trip_id: tripId, date, title: t.value.trim(), description: d.value.trim() });
        s.close(); toast('Воспоминание сохранено', { type: 'success' });
        load();
      } catch (e) {
        toast(e.message || 'Не удалось сохранить', { type: 'error' });
        save.disabled = false; save.textContent = 'Сохранить';
      }
    };
  }

  /* ---------- upload ---------- */
  function pickFiles(presetDate) {
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
    input.onchange = () => {
      const files = [...(input.files || [])];
      input.remove();
      if (files.length) openUpload(files, typeof presetDate === 'string' ? presetDate : null);
    };
    document.body.appendChild(input);
    input.click();
  }

  function openUpload(files, presetDate) {
    const days = tripDayList(trip);
    const today = todayIn(zone());
    let date = presetDate || (days.includes(today) ? today : days[0] || today);
    const chipsBox = h('div', { class: 'ph-chips' });
    const dateInput = h('input', { type: 'date', class: 'ph-field', value: date, style: 'margin-top:6px' });
    const paint = () => {
      chipsBox.replaceChildren(...days.map((d, i) => {
        const c = h('button', { class: 'ph-chip' + (d === date ? ' on' : ''), onClick: () => { date = d; dateInput.value = d; paint(); } },
          h('b', null, `День ${i + 1}`), fmtDay(d) + (d === today ? ' · сегодня' : ''));
        return c;
      }));
      chipsBox.querySelector('.on')?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
    };
    dateInput.onchange = () => { if (dateInput.value) { date = dateInput.value; paint(); } };

    const rows = files.map((f) => {
      const prev = h('img', { class: 'ph-file-prev', alt: '' });
      try { const u = URL.createObjectURL(f); prev.src = u; prev.onload = () => URL.revokeObjectURL(u); } catch {}
      const bar = h('i');
      const msg = h('div', { class: 'ph-file-msg' }, `${(f.size / 1048576).toFixed(1)} МБ`);
      const el = h('div', { class: 'ph-file' }, prev, h('div', { class: 'ph-file-body' }, h('div', { class: 'ph-file-name' }, f.name || 'Фото'), h('div', { class: 'ph-bar' }, bar), msg));
      let problem = null;
      if (f.type && !OK_TYPES.test(f.type) && !/\.(heic|heif)$/i.test(f.name)) problem = 'Неподдерживаемый формат';
      else if (!f.type && !/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) problem = 'Неподдерживаемый формат';
      else if (f.size > MAX_FILE * 3) problem = 'Файл слишком большой (больше 45 МБ)';
      if (problem) { el.classList.add('err'); msg.textContent = problem; }
      return { f, el, bar, msg, problem };
    });

    const go = h('button', { class: 'btn btn-primary' }, `Загрузить ${files.length} ${plural(files.length, 'фото', 'фото', 'фото')}`);
    const s = sheet({
      title: 'Новые фотографии',
      content: h('div', null,
        h('label', { class: 'ph-label', style: 'margin-top:0' }, 'К какому дню относятся фото?'),
        days.length ? chipsBox : null,
        dateInput,
        h('div', { class: 'ph-files' }, rows.map((r) => r.el)),
        h('div', { class: 'ph-row-btns' }, go),
      ),
    });
    paint();

    let busy = false;
    go.onclick = async () => {
      if (busy) return;
      const todo = rows.filter((r) => !r.problem && !r.done);
      if (!todo.length) { s.close(); return; }
      busy = true; go.disabled = true;
      let ok = 0;
      for (const [i, r] of todo.entries()) {
        go.textContent = `Загрузка ${i + 1} из ${todo.length}…`;
        r.bar.style.width = '35%'; r.msg.textContent = 'Сжимаю и загружаю…';
        try {
          await api.uploadPhotos(tripId, date, [r.f], () => { r.bar.style.width = '90%'; });
          r.done = true; ok++;
          r.el.classList.add('ok'); r.msg.textContent = 'Готово';
        } catch (e) {
          r.el.classList.add('err'); r.msg.textContent = e.message || 'Ошибка загрузки';
        }
      }
      busy = false;
      const failed = todo.length - ok;
      if (ok) {
        api.notify?.('photo', `${state.profile?.name || 'Один из братьев'} добавил(а) ${ok} ${plural(ok, 'фото', 'фото', 'фото')} · ${fmtDay(date)}`);
        load();
      }
      if (!failed) { toast(`Загружено ${ok} ${plural(ok, 'фото', 'фото', 'фото')}`, { type: 'success' }); s.close(); }
      else { toast(`Не загружено: ${failed}. Проверьте ошибки ниже.`, { type: 'error' }); go.disabled = false; go.textContent = 'Повторить неудачные'; rows.forEach((r) => { if (!r.done && !r.problem) r.el.classList.remove('err'); }); }
    };
  }

  /* ---------- fullscreen viewer ---------- */
  function openViewer(startId) {
    const list = [...photos].sort((a, b) => (a.date + a.created_at).localeCompare(b.date + b.created_at));
    let idx = Math.max(0, list.findIndex((p) => p.id === startId));
    const img = h('img', { alt: '' });
    const stage = h('div', { class: 'ph-v-stage' }, img);
    const count = h('div', { class: 'ph-v-count' });
    const info = h('div', { class: 'ph-v-info' });
    const close = () => { view.remove(); document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
    const view = h('div', { class: 'ph-viewer', role: 'dialog', 'aria-label': 'Просмотр фотографии' },
      h('div', { class: 'ph-v-top' },
        h('button', { class: 'ph-icon-btn', style: 'color:#fff', 'aria-label': 'Закрыть', onClick: close }, icon('x', 20)),
        count,
        h('span', { style: 'width:38px' }),
      ),
      h('button', { class: 'ph-v-nav prev', 'aria-label': 'Назад', onClick: () => go(-1) }, icon('chevron-left', 22)),
      h('button', { class: 'ph-v-nav next', 'aria-label': 'Вперёд', onClick: () => go(1) }, icon('chevron-right', 22)),
      stage, info,
    );

    function show() {
      const p = list[idx];
      if (!p) { close(); return; }
      count.textContent = `${idx + 1} / ${list.length}`;
      img.style.opacity = '0.25'; img.style.transform = 'translateX(0)';
      signedUrl(p.storage_path).then((u) => {
        if (list[idx] !== p) return;
        img.onload = () => { img.style.opacity = '1'; };
        img.src = u || '';
      });
      // preload neighbours
      [list[idx + 1], list[idx - 1]].forEach((n) => n && signedUrl(n.storage_path).then((u) => { if (u) { const i = new Image(); i.src = u; } }));
      info.replaceChildren(
        h('div', { class: 'ph-v-cap' }, p.caption || 'Без подписи'),
        p.description ? h('div', { class: 'ph-v-desc' }, p.description) : null,
        h('div', { class: 'ph-v-meta' }, icon('user', 14), memberName(p.uploaded_by) || '—', '·', icon('calendar', 14), fmtDay(p.date, true)),
        h('div', { class: 'ph-v-actions' },
          h('button', { onClick: () => editPhoto(p) }, icon('pencil', 20), 'Изменить'),
          h('button', { onClick: () => shareOrDownload(p) }, icon(navigator.share ? 'share' : 'download', 20), navigator.share ? 'Поделиться' : 'Скачать'),
          h('button', { class: 'danger', onClick: () => removePhoto(p) }, icon('trash-2', 20), 'Удалить'),
        ),
      );
    }
    function go(d) {
      const n = idx + d;
      if (n < 0 || n >= list.length) { img.style.transform = 'translateX(0)'; return; }
      idx = n; show();
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    }
    let sx = 0, sy = 0, dx = 0, tracking = false;
    stage.addEventListener('touchstart', (e) => { if (e.touches.length !== 1) return; tracking = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; img.style.transition = 'none'; }, { passive: true });
    stage.addEventListener('touchmove', (e) => {
      if (!tracking) return;
      dx = e.touches[0].clientX - sx;
      const dy = e.touches[0].clientY - sy;
      if (Math.abs(dy) > Math.abs(dx) * 1.5) return;
      img.style.transform = `translateX(${dx}px)`;
    }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (!tracking) return; tracking = false;
      img.style.transition = '';
      const dy = (e.changedTouches[0]?.clientY || sy) - sy;
      if (dy > 120 && Math.abs(dx) < 60) { close(); return; }
      if (dx < -60) go(1); else if (dx > 60) go(-1); else img.style.transform = 'translateX(0)';
    });

    async function editPhoto(p) {
      const days = tripDayList(trip);
      const cap = h('input', { class: 'ph-field', value: p.caption || '', placeholder: 'Короткая подпись', maxlength: 140 });
      const desc = h('textarea', { class: 'ph-field', placeholder: 'История этого кадра' }, p.description || '');
      const date = h('select', { class: 'ph-field' }, days.map((d, i) => h('option', { value: d, selected: d === p.date }, `День ${i + 1} — ${fmtDay(d)}`)));
      if (!days.includes(p.date)) date.prepend(h('option', { value: p.date, selected: true }, fmtDay(p.date, true)));
      const save = h('button', { class: 'btn btn-primary' }, 'Сохранить');
      const s = sheet({ title: 'Подпись и описание', content: h('div', null,
        h('label', { class: 'ph-label', style: 'margin-top:0' }, 'Подпись'), cap,
        h('label', { class: 'ph-label' }, 'Описание'), desc,
        h('label', { class: 'ph-label' }, 'День'), date,
        h('div', { class: 'ph-row-btns' }, save)) });
      save.onclick = async () => {
        save.disabled = true;
        try {
          const patch = { caption: cap.value.trim(), description: desc.value.trim(), date: date.value };
          await api.updatePhoto(p.id, patch);
          Object.assign(p, patch);
          s.close(); show(); toast('Сохранено', { type: 'success' });
          scheduleReload();
        } catch (e) { toast(e.message || 'Не удалось сохранить', { type: 'error' }); save.disabled = false; }
      };
    }

    async function removePhoto(p) {
      const ok = await confirmDialog({ title: 'Удалить фото?', text: 'Фотография исчезнет у всех троих. Это нельзя отменить.', okText: 'Удалить', danger: true });
      if (!ok) return;
      try {
        await api.deletePhoto(p);
        list.splice(idx, 1);
        photos = photos.filter((x) => x.id !== p.id);
        toast('Фото удалено', { type: 'success' });
        if (!list.length) close(); else { idx = Math.min(idx, list.length - 1); show(); }
        scheduleReload();
      } catch (e) { toast(e.message || 'Не удалось удалить', { type: 'error' }); }
    }

    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    document.body.appendChild(view);
    cleanups.push(close);
    show();
  }

  await load();

  return () => {
    disposed = true;
    clearTimeout(reloadTimer);
    loader.disconnect();
    cleanups.forEach((fn) => { try { fn(); } catch {} });
    document.querySelectorAll('.ph-viewer').forEach((n) => n.remove());
    document.body.style.overflow = '';
  };
}

export async function shareOrDownload(p) {
  try {
    const url = await signedUrl(p.storage_path);
    if (!url) throw new Error('Нет ссылки на файл');
    const name = `ake-ukelar-${p.date}-${String(p.id).slice(0, 6)}.jpg`;
    const blob = await (await fetch(url)).blob();
    const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: p.caption || 'AKE UKELAR', text: p.caption || '' });
      return;
    }
    const a = h('a', { href: URL.createObjectURL(blob), download: name, style: 'display:none' });
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  } catch (e) {
    if (e?.name === 'AbortError') return;
    toast(e.message || 'Не удалось поделиться', { type: 'error' });
  }
}
