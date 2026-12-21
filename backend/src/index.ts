/**
 * Один процесс: Fastify API + grammY (long polling) + cron-задачи.
 * PM2 запускает его в одном экземпляре (SQLite и cron рассчитаны на одного писателя).
 */
import { configureBot, createBot } from './bot/bot.js';
import { setBot } from './bot/instance.js';
import { config } from './config.js';
import { runMigrations, sqlite } from './db/client.js';
import { syncAdminRoles } from './services/users.js';
import { buildServer } from './server.js';
import { startReminderCron } from './services/reminderCron.js';
import { initYogiLevels } from './services/yogiLevel.js';
import { startShabbatScheduler } from './services/shabbatScheduler.js';
import { startGroupSync } from './services/groupSync.js';
import { installCrashHandlers, markCleanExit, noteCrash, reportStartup } from './lib/alerts.js';
import { markPoll, setBotRunning } from './lib/health.js';

runMigrations();
// уровни йога у старых пользователей — запомнить без сообщений (после выкатки уведомлений)
initYogiLevels();
syncAdminRoles();

const app = await buildServer();
// Необработанная ошибка → записать причину и выйти; PM2 сразу перезапустит, новый процесс сообщит админу
installCrashHandlers(app.log);
// Прошлый запуск упал или был убит — тревога админу (не ждём, чтобы не задерживать старт)
void reportStartup().catch((err) => console.warn('reportStartup failed', err));

let shuttingDown = false;
const bot = config.BOT_ENABLED ? createBot() : null;

if (bot) {
  await bot.init();
  setBot(bot);
  // каждый ответ getUpdates = бот жив (для /health и сторожа)
  bot.api.config.use(async (prev, method, payload, signal) => {
    const res = await prev(method, payload, signal);
    if (method === 'getUpdates') markPoll();
    return res;
  });
  await configureBot(bot).catch((err) => app.log.warn({ err }, 'configureBot failed'));
  // Long polling. Не await: промис завершается только при остановке бота.
  bot
    .start({
      allowed_updates: ['message', 'callback_query', 'inline_query'],
      drop_pending_updates: false,
      onStart: (me) => {
        setBotRunning(true);
        app.log.info(`Bot @${me.username} started (long polling)`);
      },
    })
    .catch((err: unknown) => {
      // бот остановился с ошибкой — без него напоминания и кнопки не работают: перезапускаемся целиком
      setBotRunning(false);
      if (shuttingDown) return;
      app.log.error({ err }, 'Bot polling stopped with error');
      noteCrash('process', `Bot polling stopped: ${(err as Error)?.message ?? String(err)}`);
      setTimeout(() => process.exit(1), 500);
    });
} else {
  setBot(null);
  app.log.warn('BOT_ENABLED=false — messages are written to the log instead of Telegram');
}

const reminderTask = startReminderCron(app.log);
const announcementTask = startShabbatScheduler(app.log);
const groupSyncTask = startGroupSync(app.log);

await app.listen({ host: config.HOST, port: config.PORT });

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info(`${signal}: shutting down`);
  try {
    await reminderTask.stop();
    await announcementTask?.stop();
    await groupSyncTask?.stop();
    await bot?.stop();
    await app.close();
  } finally {
    markCleanExit();
    sqlite.close();
    process.exit(0);
  }
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
