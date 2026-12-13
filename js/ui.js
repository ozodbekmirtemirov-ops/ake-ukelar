import { attachRotator, isEnabled as rotatorEnabled } from './bgrotator.js';
import { icon } from './icons.js';

/* ---------------- DOM helper ---------------- */
export function h(tag, props, ...children) {
  if (props instanceof Node || typeof props === 'string' || Array.isArray(props) || typeof props === 'number') {
    children.unshift(props); props = null;
  }
  const svgTags = new Set(['svg','path','circle','rect','line','g','text','polyline','polygon','defs','linearGradient','stop','tspan']);
  const el = svgTags.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class' || k === 'className') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : v);
      else if (k === 'style') {
        if (typeof v === 'string') el.style.cssText = v;
        else for (const [sk, sv] of Object.entries(v)) {
          if (sv == null) continue;
          if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv;
        }
      }
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'value' && 'value' in el) el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'multiple' || k === 'autofocus') { el[k] = !!v; if (v) el.setAttribute(k, ''); }
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  appendChildren(el, children);
  return el;
}

function appendChildren(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

/* ---------------- Constants ---------------- */
export const CATEGORIES = {
  food:   { label: 'Еда',          color: '#ff9f0a', icon: 'utensils' },
  walk:   { label: 'Прогулка',     color: '#34c759', icon: 'footprints' },
  trip:   { label: 'Поездка',      color: '#5ac8fa', icon: 'map-pin' },
  sport:  { label: 'Спорт',        color: '#ff453a', icon: 'dumbbell' },
  rest:   { label: 'Отдых',        color: '#bf5af2', icon: 'moon' },
  family: { label: 'Семья',        color: '#ff6482', icon: 'heart' },
  fun:    { label: 'Развлечения',  color: '#f5b544', icon: 'gamepad-2' },
  photo:  { label: 'Фото',         color: '#64d2ff', icon: 'camera' },
  other:  { label: 'Другое',       color: '#98989d', icon: 'more-horizontal' },
};

export const STATUSES = {
  planned:     { label: 'Запланировано', color: '#5ac8fa' },
  in_progress: { label: 'Выполняется',   color: '#f5b544' },
  done:        { label: 'Выполнено',     color: '#34c759' },
  missed:      { label: 'Не выполнено',  color: '#ff453a' },
  cancelled:   { label: 'Отменено',      color: '#8e8e93' },
};

/* ---------------- Toasts ---------------- */
function toastRoot() {
  let r = document.getElementById('toasts');
  if (!r) { r = h('div', { id: 'toasts', class: 'toasts' }); document.body.appendChild(r); }
  return r;
}
export function toast(msg, { type = 'info', timeout = 3200 } = {}) {
  const ic = { info: 'info', success: 'check', error: 'alert-triangle' }[type] || 'info';
  const el = h('div', { class: `toast toast-${type}`, role: 'status' }, h('span', { class: 'toast-ic' }, icon(ic, 18)), h('span', null, msg));
  toastRoot().appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const close = () => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); };
  el.addEventListener('click', close);
  setTimeout(close, timeout);
  return close;
}

/* ---------------- Bottom sheet ---------------- */
export function sheet({ title, content, actions, onClose } = {}) {
  const backdrop = h('div', { class: 'sheet-backdrop' });
  const body = h('div', { class: 'sheet-body' }, content);
  const panel = h('div', { class: 'sheet glass', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'sheet-grabber' }),
    title ? h('div', { class: 'sheet-head' },
      h('h3', { class: 'sheet-title' }, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Закрыть', onclick: () => close() }, icon('x', 20))) : null,
    body,
    actions && actions.length ? h('div', { class: 'sheet-actions' }, actions) : null,
  );
  const wrap = h('div', { class: 'sheet-wrap' }, backdrop, panel);
  backdrop.addEventListener('click', () => close());
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(wrap);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => wrap.classList.add('open'));

  // swipe down to close
  let startY = null, dy = 0;
  panel.addEventListener('touchstart', (e) => { if (body.scrollTop <= 0) startY = e.touches[0].clientY; }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  panel.addEventListener('touchend', () => {
    if (startY == null) return;
    panel.style.transform = '';
    if (dy > 110) close();
    startY = null; dy = 0;
  });

  let closed = false;
  function close() {
    if (closed) return; closed = true;
    wrap.classList.remove('open');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => { wrap.remove(); if (!document.querySelector('.sheet-wrap')) document.body.classList.remove('no-scroll'); }, 320);
    onClose && onClose();
  }
  return { close, el: panel, body };
}

export function confirmDialog({ title = 'Вы уверены?', text = '', okText = 'Да', cancelText = 'Отмена', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; s.close(); resolve(v); };
    const s = sheet({
      title,
      content: text ? h('p', { class: 'muted', style: 'margin:0 0 8px' }, text) : h('div'),
      actions: [
        h('button', { class: 'btn btn-ghost', onclick: () => finish(false) }, cancelText),
        h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => finish(true) }, okText),
      ],
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
  });
}

/* ---------------- Misc components ---------------- */
export function emptyState({ icon: ic = 'sparkles', title, text, action } = {}) {
  return h('div', { class: 'empty glass' },
    h('div', { class: 'empty-ic' }, icon(ic, 30)),
    title ? h('div', { class: 'empty-title' }, title) : null,
    text ? h('div', { class: 'empty-text muted' }, text) : null,
    action instanceof Node ? action
      : action && action.label ? h('button', { class: 'btn btn-primary', onclick: action.onClick || action.onclick }, action.icon ? icon(action.icon, 18) : null, action.label)
      : null);
}

export function spinner(size = 22) {
  const s = icon('loader', size); s.classList.add('spin'); return h('span', { class: 'spinner' }, s);
}

export function skeleton(lines = 3) {
  return h('div', { class: 'skeleton-wrap' }, Array.from({ length: lines }, (_, i) =>
    h('div', { class: 'skeleton', style: { width: `${90 - (i % 3) * 18}%` } })));
}

const AVATAR_COLORS = ['#f5b544', '#5ac8fa', '#34c759', '#ff6482', '#bf5af2', '#ff9f0a'];
export function avatar(userId, size = 32, profile) {
  let p = profile;
  if (!p && userId && globalThis.__akeStore) p = globalThis.__akeStore.state.members.get(userId);
  const name = p?.name || p?.email || '?';
  let hash = 0; for (const ch of String(userId || name)) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  const color = p?.color || AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  return h('span', { class: 'avatar', title: name, style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px`, background: color } },
    name.trim().charAt(0).toUpperCase());
}

export function heroBackground(url, { overlay = 'default', fixed = true, rotate = true } = {}) {
  const img = h('div', { class: 'hero-bg-img', style: { backgroundImage: url ? `url("${url}")` : null } });
  if (rotate && rotatorEnabled()) { img.style.backgroundImage = ''; attachRotator(img, url); }
  return h('div', { class: ['hero-bg', fixed && 'hero-bg-fixed', `overlay-${overlay}`] }, img, h('div', { class: 'hero-bg-shade' }));
}

export function progressRing(percent = 0, size = 64, stroke = 6, color = 'var(--accent)') {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent || 0));
  const svg = h('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, class: 'ring' },
    h('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'rgba(255,255,255,.12)', 'stroke-width': stroke }),
    h('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: color, 'stroke-width': stroke, 'stroke-linecap': 'round',
      'stroke-dasharray': `${c}`, 'stroke-dashoffset': `${c * (1 - p / 100)}`, transform: `rotate(-90 ${size / 2} ${size / 2})`, class: 'ring-fg' }),
    h('text', { x: '50%', y: '50%', 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: 'currentColor', 'font-size': Math.round(size * 0.26), 'font-weight': 700 }, `${Math.round(p)}%`));
  return svg;
}

export function statusChip(status) {
  const s = STATUSES[status] || STATUSES.planned;
  return h('span', { class: 'chip status-chip', style: { '--c': s.color } }, h('i', { class: 'dot' }), s.label);
}

export function categoryChip(cat) {
  const c = CATEGORIES[cat] || CATEGORIES.other;
  return h('span', { class: 'chip cat-chip', style: { '--c': c.color } }, icon(c.icon, 14), c.label);
}

export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint ? h('span', { class: 'field-hint muted' }, hint) : null);
}

export function segmented(options, value, onChange) {
  const wrap = h('div', { class: 'seg', role: 'tablist' });
  const render = (val) => {
    clear(wrap);
    for (const o of options) {
      wrap.appendChild(h('button', { type: 'button', class: ['seg-btn', o.value === val && 'active'], role: 'tab',
        onclick: () => { render(o.value); onChange && onChange(o.value); } }, o.label));
    }
  };
  render(value);
  return wrap;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function pageHeader(title, { subtitle, back, right } = {}) {
  return h('header', { class: 'page-header' },
    back ? h('button', { class: 'icon-btn glass', 'aria-label': 'Назад', onclick: () => (typeof back === 'string' ? (location.hash = back) : history.back()) }, icon('chevron-left', 22)) : null,
    h('div', { class: 'page-header-text' },
      h('h1', { class: 'page-title' }, title),
      subtitle ? h('div', { class: 'page-subtitle muted' }, subtitle) : null),
    right || null);
}

export { icon };
