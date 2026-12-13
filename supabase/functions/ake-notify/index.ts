// notify — участник сообщает об изменении (расписание, фото, событие).
// Функция проверяет JWT, членство в пространстве, сохраняет уведомления и шлёт push двум другим братьям.
// POST { type: 'schedule'|'photo'|'trip'|'event'|'memory', message: string, url?: string }
import { createClient } from "jsr:@supabase/supabase-js@2";
import { adminClient, cors, json, pushToUsers, type PrefKey } from "../_shared/push.ts";

const PREF_BY_TYPE: Record<string, PrefKey> = {
  schedule: "schedule_changes",
  schedule_change: "schedule_changes",
  photos: "photos",
  photo: "photos",
  memory: "photos",
  trip: "events",
  event: "events",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Метод не поддерживается" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Нужна авторизация" }, 401);

  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: u, error: uErr } = await userClient.auth.getUser(auth.slice(7));
  if (uErr || !u?.user) return json({ error: "Сессия недействительна" }, 401);
  const me = u.user.id;

  let body: { type?: string; message?: string; url?: string };
  try { body = await req.json(); } catch { return json({ error: "Некорректный запрос" }, 400); }
  const type = String(body.type ?? "event");
  const pref = PREF_BY_TYPE[type];
  if (!pref) return json({ error: "Неизвестный тип уведомления" }, 400);
  const message = String(body.message ?? "").trim().slice(0, 300);
  if (!message) return json({ error: "Пустое сообщение" }, 400);
  const url = typeof body.url === "string" && body.url.startsWith("#/") ? body.url : "#/home";

  const db = adminClient();
  const { data: membership } = await db.from("ake_workspace_members").select("workspace_id").eq("user_id", me).limit(1).maybeSingle();
  if (!membership) return json({ error: "Вы не участник пространства" }, 403);
  const ws = membership.workspace_id;

  const { data: members } = await db.from("ake_workspace_members").select("user_id").eq("workspace_id", ws);
  const others = (members ?? []).map((m) => m.user_id).filter((id) => id !== me);
  if (!others.length) return json({ ok: true, sent: 0 });

  const { data: actor } = await db.from("ake_profiles").select("name").eq("id", me).maybeSingle();
  const name = actor?.name || "Один из братьев";
  const text = message.includes(name) ? message : `${name}: ${message}`;

  await db.from("ake_notifications").insert(others.map((uid) => ({
    workspace_id: ws, user_id: uid, actor_id: me, type, message: text,
  })));

  const sent = await pushToUsers(db, others, pref, {
    title: "AKE UKELAR",
    body: text,
    url,
    tag: `ake-${type}`,
  });
  return json({ ok: true, sent });
});
