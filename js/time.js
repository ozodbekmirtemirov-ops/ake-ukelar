// Timezone helpers based on Intl — no libraries.
import { DEFAULT_TZ } from '../config.js';

const pad = (n) => String(n).padStart(2, '0');

function partsOf(date, tz) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz || DEFAULT_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return {
    year: +o.year, month: +o.month, day: +o.day,
    hour: +o.hour % 24, minute: +o.minute, second: +o.second,
  };
}

export function nowParts(tz) {
  const p = partsOf(new Date(), tz);
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, hour: p.hour, minute: p.minute, second: p.second };
}

export function todayIn(tz) { return nowParts(tz).date; }

/** Offset (ms) of tz from UTC at a given instant. */
function tzOffset(date, tz) {
  const p = partsOf(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Wall-clock time in tz → real Date (UTC instant). */
export function zonedToUtc(dateStr, hour = 0, minute = 0, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, minute, 0);
  let off = tzOffset(new Date(guess), tz);
  let res = guess - off;
  const off2 = tzOffset(new Date(res), tz);
  if (off2 !== off) res = guess - off2;
  return new Date(res);
}

/** UTC instant → {date, hour, minute} in tz */
export function utcToZoned(date, tz) {
  const p = partsOf(date instanceof Date ? date : new Date(date), tz);
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, hour: p.hour, minute: p.minute };
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Inclusive list of dates from a to b. */
export function daysBetween(a, b) {
  const out = [];
  if (!a || !b || a > b) return out;
  let cur = a;
  for (let i = 0; i < 400 && cur <= b; i++) { out.push(cur); cur = addDays(cur, 1); }
  return out;
}

export function tripDays(trip) {
  if (!trip?.arrival_at || !trip?.departure_at) return [];
  const tz = trip.timezone || DEFAULT_TZ;
  return daysBetween(utcToZoned(trip.arrival_at, tz).date, utcToZoned(trip.departure_at, tz).date);
}

const MONTHS_GEN = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const MONTHS = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const WEEKDAYS = ['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'];
const WEEKDAYS_SHORT = ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];

export function weekdayRu(dateStr, short = false) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return short ? WEEKDAYS_SHORT[w] : WEEKDAYS[w];
}

/** «15 июля», opts: {year:true, weekday:true, upper:false} */
export function formatDateRu(dateStr, opts = {}) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  let s = `${d} ${MONTHS_GEN[m - 1]}`;
  if (opts.year) s += ` ${y}`;
  if (opts.weekday) s = `${weekdayRu(dateStr)}, ${s}`;
  return opts.upper ? s.toUpperCase() : s;
}

export function monthRu(m) { return MONTHS[m - 1]; }

export function formatHour(h) { return `${pad(h)}:00`; }

export function formatTimeIn(date, tz) {
  const p = utcToZoned(date, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function countdown(target) {
  const t = target instanceof Date ? target.getTime() : new Date(target).getTime();
  const total = Math.max(0, t - Date.now());
  return {
    total,
    days: Math.floor(total / 86400000),
    hours: Math.floor((total % 86400000) / 3600000),
    minutes: Math.floor((total % 3600000) / 60000),
    seconds: Math.floor((total % 60000) / 1000),
  };
}

/** For <input type="datetime-local"> */
export function toLocalInput(iso, tz) {
  if (!iso) return '';
  const p = utcToZoned(iso, tz);
  return `${p.date}T${pad(p.hour)}:${pad(p.minute)}`;
}
export function fromLocalInput(val, tz) {
  if (!val) return null;
  const [d, t] = val.split('T');
  const [h, mi] = (t || '00:00').split(':').map(Number);
  return zonedToUtc(d, h, mi, tz).toISOString();
}

/** Russian plural: plural(5, ['день','дня','дней']) */
export function plural(n, forms) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}
