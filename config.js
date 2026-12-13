// =====================================================================
//  AKE UKELAR — настройки подключения
//  Замените значения ниже на данные из вашего проекта Supabase:
//  Supabase Dashboard → Project Settings → API
// =====================================================================

// URL проекта, например: https://abcdefghijkl.supabase.co
export const SUPABASE_URL = 'https://snvanpqpevlygbhsevsa.supabase.co';

// Публичный ключ (anon / publishable). Это НЕ секретный ключ — его можно
// хранить во фронтенде. НИКОГДА не вставляйте сюда service_role ключ!
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNudmFucHFwZXZseWdiaHNldnNhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUyNTAwODMsImV4cCI6MjExMDgyNjA4M30.fVwsoETnjzJpsZjHS26YBkIH5ZoLWVdnROsPIwzYBQ8';

// Публичный VAPID-ключ для push-уведомлений (приватный хранится только
// в секретах Edge Functions). Сгенерировать: npx web-push generate-vapid-keys
export const VAPID_PUBLIC_KEY = 'BJEYZzoaL47vi7dSX71CBZLzAb-GVfqzM-5OgGOlxh8SmnIsXxg3MQzbd3iYipn8ycaEL6XQeq8yDzgBbzJTyz8';

// Часовой пояс поездки по умолчанию (Казахстан, единое время UTC+5)
export const DEFAULT_TZ = 'Asia/Almaty';

// Фоновые фотографии. Чтобы поставить свои — положите файлы в assets/bg/
// и укажите пути здесь (или замените существующие файлы с теми же именами).
export const BACKGROUNDS = {
  home: 'assets/bg/home.jpg',
  trip: 'assets/bg/trip.jpg',
  photos: 'assets/bg/photos.jpg',
  stats: 'assets/bg/stats.jpg',
  login: 'assets/bg/home.jpg',
  // Фото братьев НЕ лежат в файлах сайта (сайт публичный). Их загружают в
  // Настройки → «Фото на фоне» — они хранятся в закрытом хранилище Supabase.
  family: [],
};

const placeholder = (v) => !v || v.startsWith('YOUR_');
export const isConfigured = !placeholder(SUPABASE_URL) && !placeholder(SUPABASE_ANON_KEY);
export const isPushConfigured = !placeholder(VAPID_PUBLIC_KEY);

// Версия приложения (показывается в Настройках)
export const APP_VERSION = '1.1.0';
