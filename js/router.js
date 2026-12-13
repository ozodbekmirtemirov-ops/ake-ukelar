// Tiny hash router: #/path/:param?query
const ROUTES = [
  { pattern: /^\/home$/, page: 'home', tab: 'home' },
  { pattern: /^\/schedule$/, page: 'schedule', tab: 'schedule' },
  { pattern: /^\/photos$/, page: 'photos', tab: 'photos' },
  { pattern: /^\/photos\/([\w-]+)$/, page: 'photos', tab: 'photos', keys: ['tripId'] },
  { pattern: /^\/trips$/, page: 'trips', tab: 'home' },
  { pattern: /^\/trips\/([\w-]+)$/, page: 'trips', tab: 'home', keys: ['id'] },
  { pattern: /^\/stats$/, page: 'stats', tab: 'stats' },
  { pattern: /^\/settings$/, page: 'settings', tab: 'settings' },
  { pattern: /^\/login$/, page: 'login', tab: null },
];

export function parse(hash = location.hash) {
  const raw = (hash || '').replace(/^#/, '') || '/home';
  const [path, qs] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  for (const r of ROUTES) {
    const m = path.match(r.pattern);
    if (m) {
      const params = { ...query };
      (r.keys || []).forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { page: r.page, tab: r.tab, params, path };
    }
  }
  return { page: 'home', tab: 'home', params: query, path: '/home' };
}

export function navigate(to, { replace = false } = {}) {
  const h = to.startsWith('#') ? to : `#${to}`;
  if (replace) { history.replaceState(null, '', h); window.dispatchEvent(new HashChangeEvent('hashchange')); }
  else location.hash = h;
}

export function onRoute(fn) {
  const handler = () => fn(parse());
  window.addEventListener('hashchange', handler);
  return () => window.removeEventListener('hashchange', handler);
}

export const TAB_ORDER = ['home', 'schedule', 'photos', 'stats', 'settings'];
