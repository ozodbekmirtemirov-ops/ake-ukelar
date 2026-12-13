import { sb } from './supabase.js';
import { DEFAULT_TZ } from '../config.js';
import { toast } from './ui.js';

export const state = {
  session: null,
  user: null,
  profile: null,
  workspace: null,
  members: new Map(),
  trip: null,          // active trip (or null)
  trips: [],
  sync: navigator.onLine ? 'online' : 'offline',
  lastChangeAt: null,
};

const listeners = new Map();
export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt)?.delete(fn);
}
export function emit(evt, payload) {
  for (const fn of listeners.get(evt) || []) {
    try { fn(payload); } catch (e) { console.error(`[store] listener ${evt}`, e); }
  }
}

export function setSync(s) {
  if (state.sync === s) return;
  state.sync = s;
  emit('sync', s);
}

export function tz() { return state.trip?.timezone || DEFAULT_TZ; }

export function memberName(userId) {
  if (!userId) return 'Кто-то';
  if (userId === state.user?.id) return 'Ты';
  const p = state.members.get(userId);
  return p?.name || p?.email?.split('@')[0] || 'Брат';
}

function pickActiveTrip(trips) {
  const now = Date.now();
  const active = trips.filter((t) => t.status === 'active');
  const current = active.find((t) => new Date(t.arrival_at) <= now && new Date(t.departure_at) >= now);
  if (current) return current;
  const upcoming = active.filter((t) => new Date(t.arrival_at) > now).sort((a, b) => new Date(a.arrival_at) - new Date(b.arrival_at));
  if (upcoming[0]) return upcoming[0];
  return active.sort((a, b) => new Date(b.departure_at) - new Date(a.departure_at))[0] || null;
}

let initialized = false;
let globalBound = false;

/** Loads session, profile, workspace, members, trips; starts realtime. Returns state. */
export async function init() {
  if (!sb) return state;
  const { data: { session } } = await sb.auth.getSession();
  state.session = session;
  state.user = session?.user || null;
  if (!state.user) return state;

  // profile
  const { data: profile } = await sb.from('ake_profiles').select('*').eq('id', state.user.id).maybeSingle();
  state.profile = profile || { id: state.user.id, email: state.user.email, name: state.user.email?.split('@')[0] };

  // workspace membership
  const { data: mem, error: memErr } = await sb.from('ake_workspace_members')
    .select('workspace_id, role, workspaces:ake_workspaces(id, name, created_at)')
    .eq('user_id', state.user.id).limit(1).maybeSingle();
  if (memErr) console.warn('[store] membership', memErr);
  state.workspace = mem?.workspaces || null;
  if (!state.workspace) return state;

  await Promise.all([loadMembers(), loadTrips()]);
  await autoArchive();

  if (!initialized) {
    initialized = true;
    startRealtime();
  }
  if (!globalBound) {
    globalBound = true;
    window.addEventListener('online', () => { setSync('online'); reconnect(); });
    window.addEventListener('offline', () => setSync('offline'));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { reconnect(); }
    });
  }
  return state;
}

export async function loadMembers() {
  const { data, error } = await sb.from('ake_workspace_members')
    .select('user_id, role, profiles:ake_profiles(id, name, email, color)')
    .eq('workspace_id', state.workspace.id);
  if (error) { console.warn('[store] members', error); return; }
  state.members = new Map(data.map((m) => [m.user_id, { ...(m.profiles || {}), id: m.user_id, role: m.role }]));
}

export async function loadTrips() {
  const { data, error } = await sb.from('ake_trips').select('*')
    .eq('workspace_id', state.workspace.id).order('arrival_at', { ascending: false });
  if (error) { console.warn('[store] trips', error); return; }
  state.trips = data || [];
  const prevId = state.trip?.id;
  const keep = prevId && state.trips.find((t) => t.id === prevId && t.status === 'active');
  state.trip = keep || pickActiveTrip(state.trips);
  emit('trips', state.trips);
  emit('trip', state.trip);
}

/** Trips whose departure has passed are moved to the archive (never deleted). */
async function autoArchive() {
  const now = Date.now();
  const ended = state.trips.filter((t) => t.status === 'active' && new Date(t.departure_at).getTime() < now);
  if (!ended.length) return;
  for (const t of ended) {
    const { error } = await sb.from('ake_trips').update({ status: 'archived' }).eq('id', t.id);
    if (!error) t.status = 'archived';
  }
  state.trip = pickActiveTrip(state.trips);
  emit('trips', state.trips);
  emit('trip', state.trip);
}

export async function setActiveTrip(id) {
  const t = state.trips.find((x) => x.id === id) || null;
  state.trip = t;
  emit('trip', t);
}

/* ---------------- Realtime ---------------- */
const TABLES = ['trips', 'daily_plans', 'hourly_tasks', 'photos', 'day_memories', 'hour_checkins'];
let channel = null;
let reconnectTimer = null;

function actorOf(row) {
  return row?.updated_by || row?.uploaded_by || row?.created_by || row?.user_id || null;
}

const toastDebounce = new Map();
function notifyOthersChange(table, eventType, actorId) {
  const name = memberName(actorId);
  let text;
  if (table === 'photos') text = eventType === 'DELETE' ? `${name} удалил(а) фото` : eventType === 'INSERT' ? `${name} добавил(а) фото` : `${name} обновил(а) подпись к фото`;
  else if (table === 'trips') text = `${name} обновил(а) даты поездки`;
  else if (table === 'day_memories') text = `${name} добавил(а) воспоминание`;
  else if (table === 'hour_checkins') return;
  else text = actorId ? `${name} обновил(а) расписание` : 'Один из братьев обновил расписание';
  const key = text;
  if (toastDebounce.get(key) > Date.now() - 4000) return;
  toastDebounce.set(key, Date.now());
  toast(text, { type: 'info' });
}

function startRealtime() {
  if (!sb || !state.workspace) return;
  if (channel) { sb.removeChannel(channel); channel = null; }
  setSync('syncing');
  const wsId = state.workspace.id;
  channel = sb.channel(`ws-${wsId}`);
  for (const table of TABLES) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table: `ake_${table}`, filter: `workspace_id=eq.${wsId}` }, (p) => handleChange(table, p));
  }
  channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ake_notifications', filter: `user_id=eq.${state.user.id}` },
    (p) => handleChange('notifications', p));
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') setSync(navigator.onLine ? 'online' : 'offline');
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { setSync(navigator.onLine ? 'error' : 'offline'); scheduleReconnect(); }
    else if (status === 'CLOSED') { if (navigator.onLine) setSync('syncing'); }
  });
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(reconnect, 4000);
}

async function reconnect() {
  if (!sb || !state.workspace) return;
  const st = channel?.state;
  if (st === 'joined' && state.sync === 'online') { await loadTrips(); emit('resync', null); return; }
  startRealtime();
  await loadTrips();
  emit('resync', null); // pages should refetch their data
}

function handleChange(table, payload) {
  const { eventType } = payload;
  const row = payload.new && Object.keys(payload.new).length ? payload.new : null;
  const old = payload.old && Object.keys(payload.old).length ? payload.old : null;
  const actorId = actorOf(row || old);
  const own = !!actorId && actorId === state.user?.id;
  state.lastChangeAt = Date.now();

  if (table === 'trips') {
    if (eventType === 'DELETE') state.trips = state.trips.filter((t) => t.id !== old?.id);
    else {
      const i = state.trips.findIndex((t) => t.id === row.id);
      if (i >= 0) state.trips[i] = row; else state.trips.unshift(row);
    }
    if (state.trip && row && state.trip.id === row.id) state.trip = row.status === 'active' ? row : pickActiveTrip(state.trips);
    else if (!state.trip) state.trip = pickActiveTrip(state.trips);
    emit('trips', state.trips);
    emit('trip', state.trip);
  }

  // flash sync indicator
  setSync('syncing');
  setTimeout(() => setSync(navigator.onLine ? 'online' : 'offline'), 600);

  emit('change', { table, eventType, new: row, old, actorId, own });
  if (!own && table !== 'notifications') notifyOthersChange(table, eventType, actorId);
}

export async function signOut() {
  if (channel) { await sb.removeChannel(channel); channel = null; }
  await sb.auth.signOut();
  initialized = false;
  Object.assign(state, { session: null, user: null, profile: null, workspace: null, members: new Map(), trip: null, trips: [] });
}

globalThis.__akeStore = { state, memberName, tz };
