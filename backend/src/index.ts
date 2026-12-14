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
import { startShabbatScheduler } from './services/shabbatScheduler.js';

runMigrations();
syncAdminRoles();

const app = await buildServer();

const bot = config.BOT_ENABLED ? createBot() : null;

if (bot) {
  await bot.init();
  setBot(bot);
  await configureBot(bot).catch((err) => app.log.warn({ err }, 'configureBot failed'));
  // Long polling. Не await: промис завершается только при остановке бота.
  bot
    .start({
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: false,
      onStart: (me) => app.log.info(`Bot @${me.username} started (long polling)`),
    })
    .catch((err) => app.log.error({ err }, 'Bot polling stopped with error'));
} else {
  setBot(null);
  app.log.warn('BOT_ENABLED=false — messages are written to the log instead of Telegram');
}

const reminderTask = startReminderCron(app.log);
const announcementTask = startShabbatScheduler(app.log);

await app.listen({ host: config.HOST, port: config.PORT });

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info(`${signal}: shutting down`);
  try {
    await reminderTask.stop();
    await announcementTask?.stop();
    await bot?.stop();
    await app.close();
  } finally {
    sqlite.close();
    process.exit(0);
  }
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
