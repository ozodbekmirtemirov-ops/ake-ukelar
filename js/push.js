import { sb } from './supabase.js';
import { state } from './store.js';
import { VAPID_PUBLIC_KEY, isPushConfigured } from '../config.js';

export const PREF_KEYS = {
  reminders:        'Напоминания перед задачами',
  missed:           'Невыполненные задачи',
  checkins:         'Ежечасный вопрос «Чем ты занимался?»',
  schedule_changes: 'Изменения общего расписания',
  photos:           'Новые фотографии',
  events:           'Важные события поездки',
};

export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

/**
 * Returns {supported:boolean, reason?:string, permission}
 * reason is a human Russian explanation when not supported.
 */
export function pushSupport() {
  const permission = 'Notification' in window ? Notification.permission : 'unsupported';
  if (!window.isSecureContext) return { supported: false, permission, reason: 'Уведомления работают только по HTTPS. Откройте сайт по защищённому адресу.' };
  if (!('serviceWorker' in navigator)) return { supported: false, permission, reason: 'Этот браузер не поддерживает фоновую работу сайта (Service Worker).' };
  if (isIOS() && !isStandalone()) return { supported: false, permission, needsInstall: true,
    reason: 'На iPhone push-уведомления работают только после установки: нажмите «Поделиться» → «На экран „Домой“», затем откройте AKE UKELAR с главного экрана (нужен iOS 16.4+).' };
  if (!('PushManager' in window) || !('Notification' in window)) return { supported: false, permission, reason: 'Этот браузер не поддерживает push-уведомления. Попробуйте Chrome или Safari (iOS 16.4+).' };
  if (!isPushConfigured) return { supported: false, permission, reason: 'Push-уведомления ещё не настроены: администратор должен указать VAPID-ключ в config.js.' };
  return { supported: true, permission };
}

export function isSupported() { return pushSupport().supported; }
export function supportExplanation() { return pushSupport().reason || ''; }
export function permission() { return 'Notification' in window ? Notification.permission : 'unsupported'; }

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export async function getRegistration() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg) return reg;
  // не ждём вечно, если Service Worker ещё не установлен
  return Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 4000))]);
}

export async function currentSubscription() {
  const reg = await getRegistration();
  return reg?.pushManager ? reg.pushManager.getSubscription() : null;
}

export async function isSubscribed() {
  try { return !!(await currentSubscription()); } catch { return false; }
}

/** Ask permission, subscribe, save to DB. Throws Error with Russian message. */
export async function subscribe() {
  const sup = pushSupport();
  if (!sup.supported) throw new Error(sup.reason);
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied'
    ? 'Уведомления запрещены. Разрешите их в настройках браузера/телефона для этого сайта.'
    : 'Разрешение на уведомления не получено.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
  }
  const json = sub.toJSON();
  const { error } = await sb.from('ake_push_subscriptions').upsert({
    user_id: state.user.id, endpoint: json.endpoint, subscription: json, user_agent: navigator.userAgent.slice(0, 250),
  }, { onConflict: 'endpoint' });
  if (error) throw new Error('Не удалось сохранить подписку: ' + error.message);
  await ensurePrefs();
  return sub;
}

export async function unsubscribe() {
  const sub = await currentSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => {});
  await sb.from('ake_push_subscriptions').delete().eq('endpoint', endpoint);
}

const DEFAULT_PREFS = { reminders: true, missed: true, schedule_changes: true, photos: true, events: true, checkins: true, lead_minutes: 10 };

export async function ensurePrefs() {
  const { data } = await sb.from('ake_notification_prefs').select('*').eq('user_id', state.user.id).maybeSingle();
  if (data) return data;
  const { data: created, error } = await sb.from('ake_notification_prefs').upsert({ user_id: state.user.id, ...DEFAULT_PREFS }).select().single();
  if (error) { console.warn('[push] prefs', error); return { user_id: state.user.id, ...DEFAULT_PREFS }; }
  return created;
}

export async function loadPrefs() { return ensurePrefs(); }
export async function getPrefs() { return ensurePrefs(); }

export async function savePrefs(patch) {
  const allowed = {};
  for (const k of [...Object.keys(PREF_KEYS), 'lead_minutes']) if (k in patch) allowed[k] = patch[k];
  const { data, error } = await sb.from('ake_notification_prefs').upsert({ user_id: state.user.id, ...allowed }).select().single();
  if (error) throw new Error('Не удалось сохранить настройки уведомлений');
  return data;
}

/** Local notification via SW (used by in-app reminder loop when tab is open). */
export async function localNotify(title, body, url = '#/schedule') {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const reg = await getRegistration();
    if (!reg) return false;
    await reg.showNotification(title, { body, icon: 'assets/icons/icon-192.png', badge: 'assets/icons/icon-192.png', data: { url }, tag: `local-${title}` });
    return true;
  } catch { return false; }
}
