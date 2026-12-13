// reminders — запускается cron каждые 5 минут (см. migrations/005_cron.sql).
// 1) Напоминание о начале задачи за lead_minutes (настройка каждого брата).
// 2) «Задача не отмечена», если час прошёл, а статус всё ещё «Запланировано»/«Выполняется».
// 3) Вопрос «Чем ты занимался?» за прошедший час без отметки (08:00–23:00).
// 4) Завершённые поездки переводятся в архив.
// Повторы исключены таблицей sent_reminders. Сайт НЕ следит за телефоном — только план и ручные отметки.
import { adminClient, addDays, cors, getSecret, json, nowParts, pad, pushToUsers, zonedToUtc } from "../_shared/push.ts";

const MIN = 60_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = adminClient();
  const secret = await getSecret(db, "CRON_SECRET", "cron_secret");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "forbidden" }, 403);

  const now = new Date();
  // Разовая выгрузка фоновых фото в закрытое хранилище (если администратор положил их в ake_bg_upload)
  const { data: ups } = await db.from("ake_bg_upload").select("name, data");
  if (ups?.length) {
    const { data: w } = await db.from("ake_workspaces").select("id").order("created_at").limit(1).single();
    for (const u of ups) {
      const hex = String(u.data).replace(/^\\x/, "");
      const bytes = new Uint8Array(hex.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
      const { error: upErr } = await db.storage.from("ake-photos").upload(`${w!.id}/_bg/${u.name}`, bytes, { contentType: "image/jpeg", upsert: true });
      if (!upErr) await db.from("ake_bg_upload").delete().eq("name", u.name);
      else console.error("bg upload", u.name, upErr.message);
    }
  }
  const stats = { start: 0, missed: 0, checkin: 0, archived: 0 };

  const { data: archived } = await db.rpc("ake_archive_finished_trips");
  stats.archived = Number(archived ?? 0);

  const { data: trips, error } = await db.from("ake_trips").select("*").eq("status", "active")
    .lte("arrival_at", new Date(now.getTime() + 24 * 60 * MIN).toISOString())
    .gte("departure_at", new Date(now.getTime() - 2 * 60 * MIN).toISOString());
  if (error) return json({ error: error.message }, 500);

  // Отметить отправку; false — если уже было отправлено
  async function claim(taskId: string, kind: string) {
    const { error } = await db.from("ake_sent_reminders").insert({ task_id: taskId, kind });
    return !error;
  }

  for (const trip of trips ?? []) {
    const tz = trip.timezone || "Asia/Almaty";
    const local = nowParts(tz, now);
    const { data: members } = await db.from("ake_workspace_members").select("user_id").eq("workspace_id", trip.workspace_id);
    const userIds = (members ?? []).map((m) => m.user_id);
    if (!userIds.length) continue;
    const { data: prefs } = await db.from("ake_notification_prefs").select("user_id, lead_minutes").in("user_id", userIds);
    const lead = (uid: string) => prefs?.find((p) => p.user_id === uid)?.lead_minutes ?? 10;

    const dates = [addDays(local.date, -1), local.date, addDays(local.date, 1)];
    const { data: tasks } = await db.from("ake_hourly_tasks").select("*").eq("trip_id", trip.id).in("date", dates);

    for (const t of tasks ?? []) {
      const start = zonedToUtc(t.date, t.hour, 0, tz).getTime();
      const end = start + 60 * MIN;
      const label = `${pad(t.hour)}:00 — ${t.title}`;

      // 1) скоро начало
      if (t.status === "planned") {
        for (const uid of userIds) {
          const before = start - now.getTime();
          const l = lead(uid) * MIN;
          if (before > 0 && before <= l + 2 * MIN && await claim(t.id, `start:${uid}`)) {
            stats.start += await pushToUsers(db, [uid], "reminders", {
              title: "У тебя запланировано занятие",
              body: `${label}. Не забудь начать!`,
              url: `#/schedule?date=${t.date}`,
              tag: `start-${t.id}`,
            });
          }
        }
      }

      // 2) час прошёл, задача не отмечена (только за последние 3 часа, чтобы не засыпать старыми)
      if ((t.status === "planned" || t.status === "in_progress") &&
          now.getTime() > end + 5 * MIN && now.getTime() < end + 3 * 60 * MIN &&
          await claim(t.id, "missed")) {
        stats.missed += await pushToUsers(db, userIds, "missed", {
          title: "Задача не отмечена",
          body: `${label}. Выполнили? Отметьте статус или укажите причину.`,
          url: `#/schedule?date=${t.date}`,
          tag: `missed-${t.id}`,
        });
      }
    }

    // 3) «Чем ты занимался в этот час?» — за предыдущий час, только во время поездки
    const arrival = new Date(trip.arrival_at).getTime();
    const departure = new Date(trip.departure_at).getTime();
    const prevHourStart = zonedToUtc(local.date, local.hour, 0, tz).getTime() - 60 * MIN;
    const prev = nowParts(tz, new Date(prevHourStart));
    if (prev.hour >= 8 && prev.hour <= 23 && prevHourStart >= arrival && prevHourStart < departure && local.minute >= 5) {
      const { data: checkins } = await db.from("ake_hour_checkins").select("user_id")
        .eq("trip_id", trip.id).eq("date", prev.date).eq("hour", prev.hour);
      const hasTask = (tasks ?? []).some((t) => t.date === prev.date && t.hour === prev.hour && t.status === "done");
      if (!hasTask) {
        for (const uid of userIds) {
          if (checkins?.some((c) => c.user_id === uid)) continue;
          if (await claim(trip.id, `checkin:${prev.date}:${prev.hour}:${uid}`)) {
            stats.checkin += await pushToUsers(db, [uid], "checkins", {
              title: "Этот час пока не отмечен",
              body: `${pad(prev.hour)}:00–${pad((prev.hour + 1) % 24)}:00. Чем ты занимался?`,
              url: `#/schedule?date=${prev.date}&checkin=${prev.hour}`,
              tag: `checkin-${prev.date}-${prev.hour}`,
            });
          }
        }
      }
    }
  }

  // чистим старые отметки (> 30 дней)
  await db.from("ake_sent_reminders").delete().lt("sent_at", new Date(now.getTime() - 30 * 24 * 60 * MIN).toISOString());
  return json({ ok: true, ...stats });
});
