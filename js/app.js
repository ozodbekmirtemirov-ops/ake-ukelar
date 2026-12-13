import { sb, isConfigured } from './supabase.js';
import * as store from './store.js';
import * as bg from './bgrotator.js';
import { parse, onRoute, navigate, TAB_ORDER } from './router.js';
import { h, icon, clear, heroBackground, toast, spinner } from './ui.js';
import { BACKGROUNDS } from '../config.js';

const app = document.getElementById('app');
let current = { cleanup: null, page: null, tab: null, el: null };
let navEl = null;
let syncEl = null;

const NAV = [
  { tab: 'home', label: 'Главная', icon: 'home', href: '#/home' },
  { tab: 'schedule', label: 'Расписание', icon: 'calendar-clock', href: '#/schedule' },
  { tab: 'photos', label: 'Фото', icon: 'image', href: '#/photos' },
  { tab: 'stats', label: 'Статистика', icon: 'bar-chart-3', href: '#/stats' },
  { tab: 'settings', label: 'Настройки', icon: 'settings', href: '#/settings' },
];

/* ---------- shell ---------- */
function buildNav() {
  navEl = h('nav', { class: 'tabbar glass', 'aria-label': 'Навигация' },
    NAV.map((n) => h('a', { href: n.href, class: 'tab', dataset: { tab: n.tab } },
      h('span', { class: 'tab-ic' }, icon(n.icon, 23)), h('span', { class: 'tab-label' }, n.label))));
  document.body.appendChild(navEl);
}
function setActiveTab(tab) {
  if (!navEl) return;
  navEl.hidden = !tab;
  document.body.classList.toggle('has-tabbar', !!tab);
  navEl.querySelectorAll('.tab').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
}

const SYNC_LABEL = { online: 'Синхронизировано', syncing: 'Синхронизация…', offline: 'Нет сети', error: 'Ошибка синхронизации' };
function buildSync() {
  syncEl = h('button', { class: 'sync-pill glass', 'aria-live': 'polite', onclick: () => toast(SYNC_LABEL[store.state.sync] + (store.state.sync === 'online' ? ' — все трое видят одно и то же' : '')) },
    h('i', { class: 'sync-dot' }), h('span', { class: 'sync-text' }));
  document.body.appendChild(syncEl);
  renderSync(store.state.sync);
  store.on('sync', renderSync);
}
function renderSync(s) {
  if (!syncEl) return;
  syncEl.dataset.state = s;
  syncEl.querySelector('.sync-text').textContent = SYNC_LABEL[s] || s;
  syncEl.title = SYNC_LABEL[s] || s;
}

/* ---------- special screens ---------- */
function setupScreen() {
  clear(app);
  const step = (n, title, text) => h('li', { class: 'setup-step' }, h('span', { class: 'setup-n' }, n), h('div', null, h('b', null, title), h('div', { class: 'muted small' }, text)));
  app.append(h('main', { class: 'page page-center' },
    heroBackground(BACKGROUNDS.home, { overlay: 'strong' }),
    h('div', { class: 'setup glass fade-up' },
      h('div', { class: 'brand-mark' }, icon('mountain', 28)),
      h('h1', { class: 'brand-title sm' }, 'AKE UKELAR'),
      h('p', { class: 'muted' }, 'Сайт готов, но ещё не подключён к базе данных. Без настоящей базы он не будет делать вид, что работает.'),
      h('ol', { class: 'setup-steps' },
        step(1, 'Создайте проект Supabase', 'supabase.com → New project. Выполните SQL-файлы из папки supabase/migrations по порядку.'),
        step(2, 'Откройте config.js', 'Вставьте SUPABASE_URL и SUPABASE_ANON_KEY из Project Settings → API.'),
        step(3, 'Для push-уведомлений', 'Добавьте VAPID_PUBLIC_KEY и разверните Edge Functions (инструкция в README.md).'),
        step(4, 'Создайте 3 аккаунта', 'Authentication → Users → Add user, затем выполните supabase/seed_workspace.sql.')),
      h('p', { class: 'muted small' }, 'Подробная инструкция — в файле README.md.'))));
}

function noWorkspaceScreen() {
  clear(app);
  app.append(h('main', { class: 'page page-center' },
    heroBackground(BACKGROUNDS.home, { overlay: 'strong' }),
    h('div', { class: 'setup glass fade-up' },
      h('div', { class: 'brand-mark' }, icon('users', 28)),
      h('h2', null, 'Аккаунт ещё не добавлен в общее пространство'),
      h('p', { class: 'muted' }, `Вы вошли как ${store.state.user?.email}. Чтобы видеть общее расписание и фото, администратор должен добавить этот аккаунт в рабочее пространство братьев (supabase/seed_workspace.sql).`),
      h('div', { class: 'row gap' },
        h('button', { class: 'btn btn-ghost', onclick: () => location.reload() }, icon('refresh-cw', 18), 'Проверить снова'),
        h('button', { class: 'btn btn-primary', onclick: async () => { await store.signOut(); navigate('/login'); boot(); } }, icon('log-out', 18), 'Выйти')))));
}

function loadingScreen() {
  clear(app);
  app.append(h('main', { class: 'page page-center' },
    heroBackground(BACKGROUNDS.home, { overlay: 'strong' }),
    h('div', { class: 'boot fade-up' }, h('div', { class: 'brand-title' }, 'AKE UKELAR'), h('div', { class: 'brand-motto' }, 'Every Hour Matters'), spinner(26))));
}

/* ---------- routing ---------- */
const pageCache = {};
let navSeq = 0;

async function render(route) {
  const seq = ++navSeq;
  const authed = !!store.state.user;
  if (!authed && route.page !== 'login') { navigate('/login', { replace: true }); return; }
  if (authed && route.page === 'login') { navigate('/home', { replace: true }); return; }
  if (authed && !store.state.workspace) { setActiveTab(null); noWorkspaceScreen(); return; }

  let mod;
  try {
    mod = pageCache[route.page] || (pageCache[route.page] = await import(`./pages/${route.page}.js`));
  } catch (e) {
    console.error(e);
    delete pageCache[route.page];
    toast('Не удалось загрузить страницу. Проверьте интернет.', { type: 'error' });
    return;
  }
  if (seq !== navSeq) return;

  // direction for transition
  const prevIdx = TAB_ORDER.indexOf(current.tab);
  const nextIdx = TAB_ORDER.indexOf(route.tab);
  const dir = prevIdx < 0 || nextIdx < 0 || prevIdx === nextIdx ? 'up' : nextIdx > prevIdx ? 'left' : 'right';

  if (current.cleanup) { try { current.cleanup(); } catch (e) { console.error(e); } }
  const old = current.el;
  const el = h('main', { class: `page page-${route.page} enter-${dir}` });
  current = { cleanup: null, page: route.page, tab: route.tab, el };
  setActiveTab(route.tab);
  if (old) { old.classList.add('leaving'); setTimeout(() => old.remove(), 260); } else clear(app);
  app.appendChild(el);
  window.scrollTo({ top: 0 });
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('entered')));

  try {
    const cleanup = await mod.mount(el, route.params || {});
    if (seq !== navSeq) { cleanup && cleanup(); return; }
    current.cleanup = typeof cleanup === 'function' ? cleanup : null;
  } catch (e) {
    console.error(e);
    el.append(h('div', { class: 'card glass error-card' }, icon('alert-triangle', 22), h('div', null, h('b', null, 'Ошибка на странице'), h('div', { class: 'muted small' }, e.message || String(e)))));
  }
}

/* ---------- boot ---------- */
let routeBound = false;
let bgBound = false;
async function boot() {
  if (!isConfigured) { setupScreen(); return; }
  if (!store.state.user) loadingScreen();
  try { await store.init(); } catch (e) {
    console.error(e);
    toast('Не удалось подключиться к базе. Проверьте интернет.', { type: 'error' });
  }
  if (!routeBound) { routeBound = true; onRoute(render); }
  if (store.state.user && store.state.workspace) {
    // фото братьев + все фото из галереи по очереди на фоне
    await bg.enable(store.state.workspace.id);
    if (!bgBound) { bgBound = true; store.on('change', (c) => { if (c.table === 'photos') bg.refresh(); }); }
  } else bg.disable();
  if (store.state.user && store.state.workspace) {
    import('./antilazy.js').then((m) => m.start && m.start()).catch(() => {});
  }
  render(parse());
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (!reg) return;
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw && nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          toast('Доступна новая версия — нажмите, чтобы обновить', { timeout: 10000 });
          document.querySelector('.toast:last-child')?.addEventListener('click', () => location.reload());
        }
      });
    });
  }).catch((e) => console.warn('SW', e));
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'navigate' && e.data.url) location.hash = e.data.url.replace(/^.*#/, '#');
  });
}

if (isConfigured) {
  buildNav();
  buildSync();
  sb.auth.onAuthStateChange((event) => {
    // нельзя ждать запросы Supabase внутри этого обработчика (иначе блокировка) — запускаем после него
    if (event === 'SIGNED_IN' && !store.state.user) setTimeout(() => boot(), 0);
    if (event === 'SIGNED_OUT') { store.state.user = null; store.state.workspace = null; navigate('/login', { replace: true }); }
  });
}
registerSW();
boot();
