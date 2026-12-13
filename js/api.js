import { sb, FUNCTIONS_URL } from './supabase.js';
import { state } from './store.js';

const BUCKET = 'ake-photos';
const MAX_FILE_MB = 15;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

/* ---------------- errors ---------------- */
function ruError(error, fallback = 'Что-то пошло не так') {
  if (!error) return new Error(fallback);
  const m = String(error.message || error.error_description || error || '');
  if (!navigator.onLine) return new Error('Нет подключения к интернету. Изменения не сохранены.');
  if (/JWT|token|not authenticated|401/i.test(m)) return new Error('Сессия истекла. Войдите снова.');
  if (/row-level security|permission|403|not allowed/i.test(m)) return new Error('Нет доступа к этим данным.');
  if (/duplicate key|unique/i.test(m)) return new Error('Такая запись уже существует.');
  if (/Failed to fetch|NetworkError|network/i.test(m)) return new Error('Сервер недоступен. Проверьте интернет.');
  if (/Payload too large|maximum allowed size|413/i.test(m)) return new Error(`Файл слишком большой (максимум ${MAX_FILE_MB} МБ).`);
  if (/mime|content type|invalid_mime/i.test(m)) return new Error('Неподдерживаемый формат файла.');
  console.error('[api]', error);
  return new Error(`${fallback}: ${m}`);
}
async function run(promise, fallback) {
  const { data, error } = await promise;
  if (error) throw ruError(error, fallback);
  return data;
}
function ws() {
  if (!state.workspace) throw new Error('Вы не состоите в общем пространстве.');
  return state.workspace.id;
}
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
}));

/* ================= TRIPS ================= */
export async function listTrips() {
  return run(sb.from('ake_trips').select('*').eq('workspace_id', ws()).order('arrival_at', { ascending: false }), 'Не удалось загрузить поездки');
}
export async function getTrip(id) {
  return run(sb.from('ake_trips').select('*').eq('id', id).maybeSingle(), 'Не удалось загрузить поездку');
}
export async function createTrip({ title, arrival_at, departure_at, timezone, description }) {
  if (!arrival_at || !departure_at) throw new Error('Укажите дату приезда и отъезда.');
  if (new Date(departure_at) <= new Date(arrival_at)) throw new Error('Дата отъезда должна быть позже даты приезда.');
  return run(sb.from('ake_trips').insert({
    workspace_id: ws(), title: title || 'Казахстан', arrival_at, departure_at,
    timezone: timezone || 'Asia/Almaty', description: description || null, status: 'active',
  }).select().single(), 'Не удалось создать поездку');
}
export async function updateTrip(id, patch) {
  if (patch.arrival_at && patch.departure_at && new Date(patch.departure_at) <= new Date(patch.arrival_at))
    throw new Error('Дата отъезда должна быть позже даты приезда.');
  return run(sb.from('ake_trips').update(patch).eq('id', id).select().single(), 'Не удалось сохранить поездку');
}
export async function archiveTrip(id) {
  return updateTrip(id, { status: 'archived' });
}
export async function setTripCover(tripId, file) {
  validateFile(file);
  const blob = await resizeImage(file, 2048, 0.85);
  const path = `${ws()}/${tripId}/cover/${uuid()}.${blob.ext}`;
  await run(sb.storage.from(BUCKET).upload(path, blob.blob, { contentType: blob.type, upsert: false }), 'Не удалось загрузить обложку');
  return updateTrip(tripId, { cover_path: path });
}

/* ================= DAILY PLANS & TASKS ================= */
export async function getDailyPlan(tripId, date) {
  return run(sb.from('ake_daily_plans').select('*').eq('trip_id', tripId).eq('date', date).maybeSingle(), 'Не удалось загрузить план дня');
}
async function ensureDailyPlan(tripId, date) {
  const existing = await getDailyPlan(tripId, date);
  if (existing) return existing;
  const { data, error } = await sb.from('ake_daily_plans')
    .upsert({ workspace_id: ws(), trip_id: tripId, date }, { onConflict: 'trip_id,date', ignoreDuplicates: false })
    .select().single();
  if (error) {
    const again = await getDailyPlan(tripId, date);
    if (again) return again;
    throw ruError(error, 'Не удалось создать план дня');
  }
  return data;
}
export async function setDailyPlanTitle(tripId, date, title) {
  const plan = await ensureDailyPlan(tripId, date);
  return run(sb.from('ake_daily_plans').update({ title }).eq('id', plan.id).select().single(), 'Не удалось сохранить название дня');
}
export async function getTasks(tripId, date) {
  return run(sb.from('ake_hourly_tasks').select('*').eq('trip_id', tripId).eq('date', date).order('hour'), 'Не удалось загрузить расписание');
}
export async function getTripTasks(tripId) {
  return run(sb.from('ake_hourly_tasks').select('*').eq('trip_id', tripId).order('date').order('hour'), 'Не удалось загрузить расписание');
}
export async function upsertTask({ trip_id, date, hour, title, description, category, status }) {
  if (!title || !title.trim()) throw new Error('Введите название задачи.');
  if (!(hour >= 0 && hour <= 23)) throw new Error('Неверный час.');
  const plan = await ensureDailyPlan(trip_id, date);
  const row = {
    workspace_id: ws(), trip_id, daily_plan_id: plan.id, date, hour,
    title: title.trim().slice(0, 140), description: description?.trim() || null,
    category: category || 'other', status: status || 'planned',
  };
  return run(sb.from('ake_hourly_tasks').upsert(row, { onConflict: 'trip_id,date,hour' }).select().single(), 'Не удалось сохранить задачу');
}
export async function setTaskStatus(id, status, skip_reason) {
  const patch = { status };
  if (skip_reason !== undefined) patch.skip_reason = skip_reason || null;
  return run(sb.from('ake_hourly_tasks').update(patch).eq('id', id).select().single(), 'Не удалось изменить статус');
}
export async function deleteTask(id) {
  return run(sb.from('ake_hourly_tasks').delete().eq('id', id), 'Не удалось удалить задачу');
}

/* ================= CHECK-INS ================= */
export async function getCheckins(tripId, date) {
  return run(sb.from('ake_hour_checkins').select('*').eq('trip_id', tripId).eq('date', date).order('hour'), 'Не удалось загрузить отметки');
}
export async function getTripCheckins(tripId) {
  return run(sb.from('ake_hour_checkins').select('*').eq('trip_id', tripId), 'Не удалось загрузить отметки');
}
export async function saveCheckin({ trip_id, date, hour, note, wasted }) {
  return run(sb.from('ake_hour_checkins').upsert({
    workspace_id: ws(), trip_id, date, hour, user_id: state.user.id,
    note: note?.trim() || null, wasted: !!wasted,
  }, { onConflict: 'trip_id,date,hour,user_id' }).select().single(), 'Не удалось сохранить отметку');
}

/* ================= PHOTOS ================= */
function validateFile(file) {
  const type = (file.type || '').toLowerCase();
  const isHeicName = /\.(heic|heif)$/i.test(file.name || '');
  if (!ALLOWED.includes(type) && !isHeicName) throw new Error(`«${file.name}»: можно загружать только фото (JPG, PNG, WEBP, HEIC).`);
  if (file.size > 40 * 1024 * 1024) throw new Error(`«${file.name}»: файл больше 40 МБ.`);
}

async function decode(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fallthrough */ }
  }
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode')); };
    img.src = url;
  });
}

/** Resize to max side; returns {blob, type, ext, width, height}. Falls back to original (e.g. HEIC on Chrome). */
export async function resizeImage(file, maxSide = 2048, quality = 0.85) {
  let bmp;
  try { bmp = await decode(file); } catch {
    if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`«${file.name}»: браузер не смог обработать файл, а он больше ${MAX_FILE_MB} МБ.`);
    const ext = (file.name.split('.').pop() || 'heic').toLowerCase();
    return { blob: file, type: file.type || 'image/heic', ext, width: null, height: null };
  }
  const w0 = bmp.width, h0 = bmp.height;
  const scale = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.round(w0 * scale), hgt = Math.round(h0 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = hgt;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, hgt);
  if (bmp.close) bmp.close();
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) return { blob: file, type: file.type, ext: 'jpg', width: w0, height: h0 };
  return { blob, type: 'image/jpeg', ext: 'jpg', width: w, height: hgt };
}

export async function listPhotos(tripId) {
  return run(sb.from('ake_photos').select('*').eq('trip_id', tripId).order('date').order('created_at'), 'Не удалось загрузить фотографии');
}

export async function uploadPhotos(tripId, date, files, onProgress) {
  const list = Array.from(files || []);
  if (!list.length) return [];
  list.forEach(validateFile);
  const out = [];
  const errors = [];
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    onProgress && onProgress(i, list.length);
    try {
      const r = await resizeImage(f);
      const path = `${ws()}/${tripId}/${date}/${uuid()}.${r.ext}`;
      const { error: upErr } = await sb.storage.from(BUCKET).upload(path, r.blob, { contentType: r.type, upsert: false, cacheControl: '31536000' });
      if (upErr) throw ruError(upErr, 'Не удалось загрузить фото');
      const { data, error } = await sb.from('ake_photos').insert({
        workspace_id: ws(), trip_id: tripId, date, storage_path: path, width: r.width, height: r.height,
      }).select().single();
      if (error) { await sb.storage.from(BUCKET).remove([path]); throw ruError(error, 'Не удалось сохранить фото'); }
      out.push(data);
    } catch (e) {
      errors.push(`${f.name}: ${e.message}`);
    }
  }
  onProgress && onProgress(list.length, list.length);
  if (errors.length && !out.length) throw new Error(errors.join('\n'));
  if (errors.length) out.errors = errors;
  return out;
}

export async function updatePhoto(id, patch) {
  const allowed = {};
  for (const k of ['caption', 'description', 'date']) if (k in patch) allowed[k] = patch[k];
  return run(sb.from('ake_photos').update(allowed).eq('id', id).select().single(), 'Не удалось сохранить подпись');
}

export async function deletePhoto(row) {
  await run(sb.from('ake_photos').delete().eq('id', row.id), 'Не удалось удалить фото');
  const { error } = await sb.storage.from(BUCKET).remove([row.storage_path]);
  if (error) console.warn('[api] storage remove', error);
  urlCache.delete(row.storage_path);
  return true;
}

const urlCache = new Map(); // path -> {url, exp}
const URL_TTL = 60 * 60; // seconds
export async function photoUrls(paths) {
  const result = new Map();
  const need = [];
  const now = Date.now();
  for (const p of new Set((paths || []).filter(Boolean))) {
    const c = urlCache.get(p);
    if (c && c.exp > now) result.set(p, c.url); else need.push(p);
  }
  for (let i = 0; i < need.length; i += 100) {
    const chunk = need.slice(i, i + 100);
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(chunk, URL_TTL);
    if (error) { console.warn('[api] signed urls', error); continue; }
    for (const d of data || []) {
      if (d.signedUrl) {
        urlCache.set(d.path, { url: d.signedUrl, exp: now + 50 * 60 * 1000 });
        result.set(d.path, d.signedUrl);
      }
    }
  }
  return result;
}

/* ================= BACKGROUND PHOTOS (закрытое хранилище) ================= */
export async function listBackgrounds() {
  const { data, error } = await sb.storage.from(BUCKET).list(`${ws()}/_bg`, { limit: 200, sortBy: { column: 'created_at', order: 'desc' } });
  if (error) throw ruError(error, 'Не удалось загрузить фото для фона');
  return (data || []).filter((f) => f.name && !f.name.startsWith('.')).map((f) => `${ws()}/_bg/${f.name}`);
}
export async function uploadBackgrounds(files, onProgress) {
  const list = Array.from(files || []);
  list.forEach(validateFile);
  const out = []; const errors = [];
  for (let i = 0; i < list.length; i++) {
    onProgress && onProgress(i, list.length);
    try {
      const r = await resizeImage(list[i], 1600, 0.84);
      const path = `${ws()}/_bg/${uuid()}.${r.ext}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, r.blob, { contentType: r.type, upsert: false, cacheControl: '31536000' });
      if (error) throw ruError(error, 'Не удалось загрузить фото');
      out.push(path);
    } catch (e) { errors.push(`${list[i].name}: ${e.message}`); }
  }
  onProgress && onProgress(list.length, list.length);
  if (errors.length && !out.length) throw new Error(errors.join('\n'));
  return out;
}
export async function deleteBackground(path) {
  const { error } = await sb.storage.from(BUCKET).remove([path]);
  if (error) throw ruError(error, 'Не удалось удалить фото');
}

/* ================= MEMORIES ================= */
export async function getMemories(tripId) {
  return run(sb.from('ake_day_memories').select('*').eq('trip_id', tripId).order('date'), 'Не удалось загрузить воспоминания');
}
export async function upsertMemory({ trip_id, date, title, description }) {
  return run(sb.from('ake_day_memories').upsert({
    workspace_id: ws(), trip_id, date, title: title?.trim() || null, description: description?.trim() || null,
  }, { onConflict: 'trip_id,date' }).select().single(), 'Не удалось сохранить воспоминание');
}

/* ================= NOTIFICATIONS ================= */
/** Ask the server to push an event to the other members. Fire-and-forget. */
export async function notify(type, message, extra = {}) {
  try {
    if (!state.workspace) return;
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return;
    await fetch(`${FUNCTIONS_URL}/ake-notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ workspace_id: state.workspace.id, type, message, url: extra.url || null }),
    });
  } catch (e) { console.warn('[api] notify skipped', e?.message); }
}
export async function listNotifications() {
  return run(sb.from('ake_notifications').select('*').eq('user_id', state.user.id).order('created_at', { ascending: false }).limit(50), 'Не удалось загрузить уведомления');
}
export async function markNotificationsRead() {
  return run(sb.from('ake_notifications').update({ read: true }).eq('user_id', state.user.id).eq('read', false), 'Не удалось обновить уведомления');
}

/* ================= PROFILE ================= */
export async function updateProfile(patch) {
  const allowed = {};
  for (const k of ['name', 'color']) if (k in patch) allowed[k] = patch[k];
  const row = await run(sb.from('ake_profiles').update(allowed).eq('id', state.user.id).select().single(), 'Не удалось сохранить профиль');
  state.profile = row;
  state.members.set(row.id, { ...state.members.get(row.id), ...row });
  return row;
}
