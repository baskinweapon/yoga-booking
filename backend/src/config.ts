import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  BOT_TOKEN: z.string().min(1, 'BOT_TOKEN обязателен'),
  /** false — бот не запускается, сообщения пишутся в лог (локальная разработка). */
  BOT_ENABLED: z.stringbool().default(true),
  ADMIN_IDS: z.string().default(''),
  WEBAPP_URL: z.url(),
  INIT_DATA_MAX_AGE_SEC: z.coerce.number().int().positive().default(86_400),

  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default(''),

  DATABASE_PATH: z.string().default('./data/yoga.db'),

  STUDIO_TZ: z.string().default('Europe/Moscow'),
  REMINDER_MINUTES_BEFORE: z.coerce.number().int().positive().default(120),
  CANCEL_DEADLINE_MINUTES: z.coerce.number().int().min(0).default(0),

  /** Только для NODE_ENV=development: заголовок `Authorization: dev <userId>` без Telegram. */
  DEV_AUTH_BYPASS: z.stringbool().default(false),
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error('Ошибка конфигурации (.env):\n' + z.prettifyError(parsed.error));
  process.exit(1);
}
const env = parsed.data;

try {
  new Intl.DateTimeFormat('en-US', { timeZone: env.STUDIO_TZ });
} catch {
  console.error(`STUDIO_TZ: неизвестный часовой пояс "${env.STUDIO_TZ}"`);
  process.exit(1);
}

if (env.DEV_AUTH_BYPASS && env.NODE_ENV === 'production') {
  console.error('DEV_AUTH_BYPASS нельзя включать в production');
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
};

export type Config = typeof config;
