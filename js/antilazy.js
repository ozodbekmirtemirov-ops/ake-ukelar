// Anti-laziness: friendly in-app reminders while the app is open.
// It never observes the user — it only compares the shared plan with the clock
// and asks people to mark things themselves. Background reminders come from push.
import * as store from './store.js';
import * as api from './api.js';
import { h, toast } from './ui.js';
import { icon } from './icons.js';
import * as T from './time.js';

const TICK_MS = 30000;
const CACHE_MS = 60000;
const QUIET_FROM = 0, QUIET_TO = 7; // hours 00–06 are silent

let timer = null;
let unsub = null;
let cache = { key: null, at: 0, tasks: [], checkins: [] };
let banner = null;
let bannerKey = null;

export function start() {
  if (timer) return;
  injectStyles();
  timer = setInterval(tick, TICK_MS);
  document.addEventListener('visibilitychange', onVis);
  unsub = store.on('change', (ev) => {
    if (ev && (ev.table === 'hourly_tasks' || ev.table === 'hour_checkins')) cache.at = 0;
  });
  setTimeout(tick, 4000);
}

export function stop() {
  clearInterval(timer); timer = null;
  document.removeEventListener('visibilitychange', onVis);
  if (unsub) { try { unsub(); } catch {} unsub = null; }
  closeBanner();
}

function onVis() { if (document.visibilityState === 'visible') { cache.at = 0; tick(); } }

function seen(key) { try { return localStorage.getItem('al:' + key) === '1'; } catch { return false; } }
function markSeen(key) {
  try {
    localStorage.setItem('al:' + key, '1');
    // prune old keys (keep storage small)
    const keys = Object.keys(localStorage).filter(k => k.startsWith('al:'));
    if (keys.length > 400) keys.slice(0, keys.length - 300).forEach(k => localStorage.removeItem(k));
  } catch {}
}

async function data(trip, date) {
  const key = trip.id + date;
  if (cache.key === key && Date.now() - cache.at < CACHE_MS) return cache;
  const [tasks, checkins] = await Promise.all([
    api.getTasks(trip.id, date).catch(() => []),
    api.getCheckins(trip.id, date).catch(() => []),
  ]);
  cache = { key, at: Date.now(), tasks: tasks || [], checkins: checkins || [] };
  return cache;
}

async function tick() {
  if (document.visibilityState !== 'visible' || banner) return;
  const { state } = store;
  const trip = state.trip;
  if (!trip || !state.user) return;
  const now = Date.now();
  if (now < new Date(trip.arrival_at).getTime() || now > new Date(trip.departure_at).getTime()) return;
  const tz = store.tz();
  const p = T.nowParts(tz);
  if (p.hour >= QUIET_FROM && p.hour < QUIET_TO) return;
  if (location.hash.startsWith('#/login')) return;

  let d;
  try { d = await data(trip, p.date); } catch { return; }
  const byHour = new Map(d.tasks.map(t => [t.hour, t]));
  const base = `${trip.id}:${p.date}`;

  // 1) task starting now
  const cur = byHour.get(p.hour);
  if (cur?.title && cur.status === 'planned' && p.minute < 50) {
    const key = `${base}:${p.hour}:start`;
    if (!seen(key)) return showStart(key, cur);
  }

  // 2) previous hour ended but task not closed
  const prevH = p.hour - 1;
  if (prevH >= QUIET_TO) {
    const prev = byHour.get(prevH);
    if (prev?.title && (prev.status === 'planned' || prev.status === 'in_progress')) {
      const key = `${base}:${prevH}:check`;
      if (!seen(key)) return showCheck(key, prev);
    }
    // 3) previous hour had no plan and no check-in from me
    if (!prev?.title) {
      const mine = d.checkins.find(c => c.hour === prevH && c.user_id === state.user.id);
      const key = `${base}:${prevH}:checkin`;
      if (!mine && !seen(key)) return showCheckin(key, trip, p.date, prevH);
    }
  }
}

// ---------- banners ----------
function showBanner(key, { iconName, title, text, body, actions }) {
  closeBanner();
  bannerKey = key;
  banner = h('div', { class: 'al-banner glass', role: 'status' },
    h('div', { class: 'al-head' },
      h('div', { class: 'al-ico' }, icon(iconName, 22)),
      h('div', { class: 'al-txt' }, h('div', { class: 'al-title' }, title), text ? h('div', { class: 'al-text' }, text) : null),
      h('button', { class: 'al-close', 'aria-label': 'Закрыть', onClick: () => dismiss() }, icon('x', 18))),
    body || null,
    actions?.length ? h('div', { class: 'al-actions' }, actions) : null);
  document.body.appendChild(banner);
  requestAnimationFrame(() => banner && banner.classList.add('is-in'));
  try { navigator.vibrate?.(30); } catch {}
}

function dismiss() { if (bannerKey) markSeen(bannerKey); closeBanner(); }
function closeBanner() {
  if (!banner) return;
  const b = banner; banner = null; bannerKey = null;
  b.classList.remove('is-in');
  setTimeout(() => b.remove(), 300);
}

function showStart(key, task) {
  showBanner(key, {
    iconName: 'bell',
    title: 'У тебя запланировано занятие. Не забудь начать!',
    text: `${pad(task.hour)}:00 — ${task.title}`,
    actions: [
      btn('Начать', 'play', true, async () => {
        dismiss();
        try { await api.setTaskStatus(task.id, 'in_progress'); cache.at = 0; toast('Поехали! Время пошло', { type: 'success', timeout: 1500 }); }
        catch (e) { toast(e.message || 'Не удалось обновить', { type: 'error' }); }
      }),
      btn('Позже', null, false, () => dismiss()),
    ],
  });
}

function showCheck(key, task) {
  const reason = h('input', { class: 'input al-input', placeholder: 'Если не получилось — почему? (необязательно)' });
  showBanner(key, {
    iconName: 'check-circle',
    title: 'Час закончился. Получилось?',
    text: `${pad(task.hour)}:00 — ${task.title}`,
    body: reason,
    actions: [
      btn('Выполнено', 'check', true, () => setStatus(task, 'done', null)),
      btn('Не выполнено', 'x', false, () => setStatus(task, 'missed', reason.value.trim() || null)),
    ],
  });
}

async function setStatus(task, status, reason) {
  dismiss();
  try {
    await api.setTaskStatus(task.id, status, reason);
    cache.at = 0;
    toast(status === 'done' ? 'Отлично! Ещё один час не прошёл зря' : 'Отмечено. Следующий час — новый шанс', { type: status === 'done' ? 'success' : 'info', timeout: 2000 });
  } catch (e) { toast(e.message || 'Не удалось обновить', { type: 'error' }); }
}

function showCheckin(key, trip, date, hour) {
  const note = h('input', { class: 'input al-input', placeholder: 'Например: гуляли, обедали, отдыхали…' });
  let wasted = false;
  const wBtn = h('button', { type: 'button', class: 'al-chip' }, 'Время прошло впустую');
  wBtn.addEventListener('click', () => { wasted = !wasted; wBtn.classList.toggle('is-on', wasted); });
  showBanner(key, {
    iconName: 'message-circle',
    title: 'Этот час пока не отмечен. Чем ты занимался?',
    text: `${pad(hour)}:00 — ${pad(hour + 1)}:00. Не позволяй времени проходить просто так.`,
    body: h('div', { class: 'al-body' }, note, wBtn),
    actions: [
      btn('Сохранить', 'check', true, async () => {
        dismiss();
        try {
          await api.saveCheckin({ trip_id: trip.id, date, hour, note: note.value.trim() || null, wasted });
          cache.at = 0;
          toast('Час отмечен', { type: 'success', timeout: 1500 });
        } catch (e) { toast(e.message || 'Не удалось сохранить', { type: 'error' }); }
      }),
      btn('Запланировать', 'calendar', false, () => { dismiss(); location.hash = `#/schedule?date=${date}`; }),
    ],
  });
}

function btn(label, ic, primary, onClick) {
  return h('button', { class: 'btn ' + (primary ? 'btn-primary' : 'btn-ghost') + ' al-btn', onClick }, ic ? icon(ic, 16) : null, label);
}
function pad(n) { return String(n).padStart(2, '0'); }

function injectStyles() {
  if (document.getElementById('al-styles')) return;
  const s = document.createElement('style');
  s.id = 'al-styles';
  s.textContent = `
.al-banner{position:fixed;left:12px;right:12px;top:calc(10px + env(safe-area-inset-top,0px));z-index:900;padding:14px;border-radius:22px;background:rgba(20,24,32,.82);backdrop-filter:blur(22px) saturate(1.5);-webkit-backdrop-filter:blur(22px) saturate(1.5);border:1px solid rgba(255,255,255,.12);box-shadow:0 20px 50px rgba(0,0,0,.45);transform:translateY(-140%);transition:transform .45s cubic-bezier(.2,.9,.25,1.1);max-width:560px;margin:0 auto;color:var(--text,#fff)}
.al-banner.is-in{transform:none}
.al-head{display:flex;gap:10px;align-items:flex-start}
.al-ico{width:40px;height:40px;flex:none;border-radius:12px;display:grid;place-items:center;background:linear-gradient(135deg,var(--accent,#f5b544),#ff7a45);color:#1a1200}
.al-txt{flex:1;min-width:0}
.al-title{font-weight:700;font-size:15px;line-height:1.3}
.al-text{font-size:13px;color:var(--muted,rgba(235,240,245,.62));margin-top:2px}
.al-close{width:36px;height:36px;border:0;border-radius:50%;background:rgba(255,255,255,.08);color:inherit;display:grid;place-items:center;flex:none}
.al-body{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.al-input{width:100%;margin-top:10px;min-height:44px}
.al-body .al-input{margin-top:0}
.al-chip{align-self:flex-start;min-height:36px;padding:0 12px;border-radius:18px;border:1px solid rgba(255,255,255,.18);background:transparent;color:inherit;font:inherit;font-size:13px}
.al-chip.is-on{background:var(--warn,#ff9f0a);color:#1a1200;border-color:transparent}
.al-actions{display:flex;gap:8px;margin-top:12px}
.al-btn{flex:1;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:6px}
`;
  document.head.appendChild(s);
}
