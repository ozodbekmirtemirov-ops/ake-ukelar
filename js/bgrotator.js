// Фоновые фотографии, сменяющие друг друга по очереди.
// Источники: фото из Настройки → «Фото на фоне» (закрытое хранилище) + ВСЕ фото, загруженные
// братьями в OUR PHOTOS (любой поездки). Новые фото попадают в очередь сразу
// (через realtime), без перезагрузки страницы.
import { sb } from './supabase.js';
import { BACKGROUNDS } from '../config.js';

const INTERVAL = 7000;          // сколько показывается одно фото, мс
const MAX_DB_PHOTOS = 150;
let enabled = false;            // семейные фото показываем только после входа
let dbUrls = [];                // signed URLs фотографий из галереи
let order = [];                 // текущая очередь (перемешанная)
let pos = 0;
let timer = null;
const hosts = new Set();        // контейнеры, в которых крутится фон
const preloaded = new Set();

function familyList() {
  return Array.isArray(BACKGROUNDS?.family) ? BACKGROUNDS.family.filter(Boolean) : [];
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function rebuild() {
  const current = order[pos];
  // свежие фото из галереи идут первыми, затем всё вперемешку
  const all = [...new Set([...dbUrls, ...familyList()])];
  order = enabled && all.length ? shuffle(all) : [];
  pos = Math.max(0, order.indexOf(current));
}
function preload(url) {
  if (!url || preloaded.has(url)) return;
  preloaded.add(url);
  const img = new Image(); img.decoding = 'async'; img.src = url;
}

function show(host, url, instant = false) {
  if (!url || host.dataset.url === url) return;
  host.dataset.url = url;
  const layers = host.querySelectorAll('.bgr-layer');
  const front = host.dataset.front === '1' ? layers[1] : layers[0];
  const back = front === layers[0] ? layers[1] : layers[0];
  const img = new Image();
  img.onload = () => {
    back.style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
    back.classList.remove('bgr-kb'); void back.offsetWidth; back.classList.add('bgr-kb');
    back.classList.toggle('bgr-instant', instant);
    back.classList.add('bgr-on');
    front.classList.remove('bgr-on');
    host.dataset.front = back === layers[1] ? '1' : '0';
  };
  img.src = url;
}

function tick() {
  for (const host of [...hosts]) if (!host.isConnected) hosts.delete(host);
  if (!hosts.size || order.length < 2) return;
  pos = (pos + 1) % order.length;
  hosts.forEach((h) => show(h, order[pos]));
  preload(order[(pos + 1) % order.length]);
}
function ensureTimer() {
  if (timer) return;
  timer = setInterval(() => { if (document.visibilityState === 'visible') tick(); }, INTERVAL);
}

/**
 * Превращает элемент в фон-слайдшоу. firstUrl — картинка, которая видна сразу
 * (обложка поездки или пейзаж), потом начинается очередь фотографий.
 */
export function attachRotator(host, firstUrl) {
  host.classList.add('bgr');
  if (!host.querySelector('.bgr-layer')) {
    host.append(Object.assign(document.createElement('div'), { className: 'bgr-layer' }),
      Object.assign(document.createElement('div'), { className: 'bgr-layer' }));
  }
  const start = enabled && order.length ? order[pos] : firstUrl;
  show(host, start || firstUrl, true);
  hosts.add(host);
  ensureTimer();
  preload(order[(pos + 1) % order.length]);
  return host;
}

export function isEnabled() { return enabled; }

/** Включить семейные фото (после входа) и подтянуть фото из галереи. */
export async function enable(workspaceId) {
  enabled = true;
  rebuild();
  await refresh(workspaceId);
}
export function disable() { enabled = false; dbUrls = []; rebuild(); }

let lastWs = null;
export async function refresh(workspaceId = lastWs) {
  if (!sb || !workspaceId) return;
  lastWs = workspaceId;
  try {
    const { data, error } = await sb.from('ake_photos').select('storage_path, created_at')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(MAX_DB_PHOTOS);
    if (error) throw error;
    const { photoUrls, listBackgrounds } = await import('./api.js');
    let bgPaths = [];
    try { bgPaths = await listBackgrounds(); } catch (e) { console.warn('[bg] list', e); }
    const paths = [...bgPaths, ...(data || []).map((r) => r.storage_path).filter(Boolean)];
    if (paths.length) {
      const map = await photoUrls(paths);
      dbUrls = paths.map((p) => map.get(p)).filter(Boolean);
    } else dbUrls = [];
  } catch (e) { console.warn('[bg] photos', e); }
  rebuild();
}

// подписанные ссылки живут ~1 час — обновляем очередь заранее
setInterval(() => { if (enabled) refresh(); }, 40 * 60 * 1000);
