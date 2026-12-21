import { resolve } from 'node:path';
import { z } from 'zod';

const optionalInt = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? Number(v) : undefined))
  .refine((v) => v === undefined || Number.isSafeInteger(v), 'must be an integer');

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  /* ---------- Telegram ---------- */
  BOT_TOKEN: z.string().min(1, 'BOT_TOKEN is required'),
  /** false — бот не запускается, сообщения пишутся в лог (локальная разработка). */
  BOT_ENABLED: z.stringbool().default(true),
  ADMIN_IDS: z.string().default(''),
  /** URL Mini App (GitHub Pages) — для web_app-кнопок в личке и кнопки меню. */
  WEBAPP_URL: z.url(),
  /** @username бота без @. Если пусто — берётся из getMe при старте. */
  BOT_USERNAME: z.string().trim().optional(),
  /** short name Mini App из BotFather (/newapp). Ссылка t.me/<bot>/<app>. Если пусто — t.me/<bot>?startapp */
  APP_NAME: z.string().trim().optional(),
  /** Картинка над еженедельным анонсом (крупное превью ссылки). Пусто — без картинки; не задано — brand/weekly-cover.png рядом с Mini App. */
  WEEKLY_COVER_URL: z.string().trim().optional(),
  INIT_DATA_MAX_AGE_SEC: z.coerce.number().int().positive().default(86_400),

  /* ---------- Группа студии (форум с топиками) ---------- */
  GROUP_CHAT_ID: optionalInt,
  TOPIC_ANNOUNCEMENTS_ID: optionalInt,
  TOPIC_ASANAS_ID: optionalInt,
  /** Тема Gallery: фото с занятий от преподавателей */
  TOPIC_GALLERY_ID: optionalInt,
  /** Публичная ссылка на группу (https://t.me/…) — кнопка «Open the group chat» в ответах бота */
  GROUP_URL: z.string().trim().default(''),

  /* ---------- API ---------- */
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default(''),
  /** Публичный адрес API (для ссылок на картинки): https://api.example.com */
  PUBLIC_URL: z.url().default('http://localhost:3000'),
  UPLOADS_DIR: z.string().default('./uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(10),

  /* ---------- Данные ---------- */
  DATABASE_PATH: z.string().default('./data/yoga.db'),

  /* ---------- Студия ---------- */
  STUDIO_NAME: z.string().default('The Holy Yoga'),
  STUDIO_TZ: z.string().default('Asia/Jerusalem'),
  REMINDER_MINUTES_BEFORE: z.coerce.number().int().positive().default(120),
  CANCEL_DEADLINE_MINUTES: z.coerce.number().int().min(0).default(0),
  /** Отмена позже, чем за N минут до начала, разрешена, но считается поздней (0 — не отмечать). */
  LATE_CANCEL_MINUTES: z.coerce.number().int().min(0).default(180),
  /** Лист ожидания: если до начала больше N минут — освободившееся место автоматически отдаём первому в очереди,
   *  ближе к началу — пишем всем в очереди «место освободилось», записывается тот, кто успел. */
  WAITLIST_AUTO_BOOK_MINUTES: z.coerce.number().int().min(0).default(120),

  /* ---------- Анонс недели после Шаббата ---------- */
  ANNOUNCEMENTS_ENABLED: z.stringbool().default(true),
  /** Город Hebcal для расчёта Хавдалы */
  SHABBAT_CITY: z.string().default('Tel Aviv'),
  /** Через сколько минут после Хавдалы публиковать анонс */
  ANNOUNCE_DELAY_MIN: z.coerce.number().int().min(0).default(120),

  /* ---------- Мониторинг ---------- */
  /** Куда слать тревоги (id чата/группы). Пусто — в личку всем ADMIN_IDS */
  ALERT_CHAT_ID: optionalInt,
  /** Сторож: адрес проверки и интервал */
  WATCHDOG_URL: z.string().default(''),
  WATCHDOG_INTERVAL_SEC: z.coerce.number().int().min(10).default(60),
  /** Имя процесса в PM2, который сторож перезапускает */
  WATCHDOG_PM2_APP: z.string().default('yoga-backend'),

  /** Только для NODE_ENV=development: заголовок `Authorization: dev <userId>` без Telegram. */
  DEV_AUTH_BYPASS: z.stringbool().default(false),
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid configuration (.env):\n' + z.prettifyError(parsed.error));
  process.exit(1);
}
const env = parsed.data;

try {
  new Intl.DateTimeFormat('en-US', { timeZone: env.STUDIO_TZ });
} catch {
  console.error(`STUDIO_TZ: unknown time zone "${env.STUDIO_TZ}"`);
  process.exit(1);
}

if (env.DEV_AUTH_BYPASS && env.NODE_ENV === 'production') {
  console.error('DEV_AUTH_BYPASS must not be enabled in production');
  process.exit(1);
}

const adminIds = new Set(
  env.ADMIN_IDS.split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
    .filter(Number.isSafeInteger),
);

const corsOrigins = env.CORS_ORIGIN.split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export const config = {
  ...env,
  isDev: env.NODE_ENV === 'development',
  adminIds,
  corsOrigins,
  devAuthBypass: env.DEV_AUTH_BYPASS && env.NODE_ENV === 'development',
  uploadsDir: resolve(env.UPLOADS_DIR),
  publicUrl: env.PUBLIC_URL.replace(/\/$/, ''),
};

export type Config = typeof config;
