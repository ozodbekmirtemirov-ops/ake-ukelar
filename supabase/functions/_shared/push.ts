// Общий код для edge-функций AKE UKELAR: отправка Web Push и работа со временем поездки.
import webpush from "npm:web-push@3.6.7";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Секреты берутся из переменных окружения, а если их нет — из служебной таблицы
// public.ake_server_config (доступна только service_role, у клиентов доступа нет).
let cfgCache: Record<string, string> | null = null;
export async function serverConfig(db: SupabaseClient): Promise<Record<string, string>> {
  if (cfgCache) return cfgCache;
  const { data } = await db.from("ake_server_config").select("key, value");
  cfgCache = Object.fromEntries((data ?? []).map((r: { key: string; value: string }) => [r.key, r.value]));
  return cfgCache;
}
export async function getSecret(db: SupabaseClient, envName: string, key: string): Promise<string | undefined> {
  return Deno.env.get(envName) || (await serverConfig(db))[key];
}

let vapidReady = false;
async function initVapid(db: SupabaseClient) {
  if (vapidReady) return true;
  const pub = await getSecret(db, "VAPID_PUBLIC_KEY", "vapid_public");
  const priv = await getSecret(db, "VAPID_PRIVATE_KEY", "vapid_private");
  const subj = (await getSecret(db, "VAPID_SUBJECT", "vapid_subject")) ?? "mailto:admin@ake.local";
  if (!pub || !priv) return false;
  webpush.setVapidDetails(subj, pub, priv);
  vapidReady = true;
  return true;
}

/** Payload, который получает sw.js: { title, body, url, tag } */
export type PushPayload = { title: string; body: string; url?: string; tag?: string };

export type PrefKey = "reminders" | "missed" | "schedule_changes" | "photos" | "events" | "checkins";

/**
 * Отправить push указанным пользователям с учётом их настроек.
 * Возвращает число успешно доставленных сообщений. Просроченные подписки (404/410) удаляются.
 */
export async function pushToUsers(
  db: SupabaseClient, userIds: string[], pref: PrefKey, payload: PushPayload,
): Promise<number> {
  if (!userIds.length || !(await initVapid(db))) return 0;
  const { data: prefs } = await db.from("ake_notification_prefs").select("*").in("user_id", userIds);
  const allowed = userIds.filter((id) => {
    const p = prefs?.find((x) => x.user_id === id);
    return !p || p[pref] !== false;
  });
  if (!allowed.length) return 0;
  const { data: subs } = await db.from("ake_push_subscriptions").select("id, subscription").in("user_id", allowed);
  let ok = 0;
  const dead: string[] = [];
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify(payload), { TTL: 3600, urgency: "high" });
      ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.push(s.id);
      else console.error("push error", code, (e as Error).message);
    }
  }));
  if (dead.length) await db.from("ake_push_subscriptions").delete().in("id", dead);
  return ok;
}

// ---------- время в часовом поясе поездки ----------
export function nowParts(tz: string, d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

function tzOffsetMs(tz: string, d: Date) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - d.getTime();
}

/** Момент начала часа `hour` в день `date` по часовому поясу tz → Date (UTC). */
export function zonedToUtc(date: string, hour: number, minute: number, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hour, minute));
  const off = tzOffsetMs(tz, guess);
  const res = new Date(guess.getTime() - off);
  const off2 = tzOffsetMs(tz, res); // поправка на переход времени
  return off2 === off ? res : new Date(guess.getTime() - off2);
}

export function addDays(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export const pad = (n: number) => String(n).padStart(2, "0");
