import { buildServer } from './api/server.js';
import { configureBot, createBot } from './bot/bot.js';
import { setNotifyBot } from './bot/notify.js';
import { config } from './config.js';
import { runMigrations, sqlite } from './db/client.js';
import { startReminderJob } from './jobs/reminders.js';

runMigrations();

const app = await buildServer();

const bot = config.BOT_ENABLED ? createBot() : null;
setNotifyBot(bot);

if (bot) {
  await bot.init();
  await configureBot(bot).catch((err) => app.log.warn({ err }, 'configureBot failed'));
  // Long polling. Не await: промис завершается только при остановке бота.
  bot
    .start({
      allowed_updates: ['message'],
      onStart: (me) => app.log.info(`Bot @${me.username} started (long polling)`),
    })
    .catch((err) => app.log.error({ err }, 'Bot polling stopped with error'));
} else {
  app.log.warn('BOT_ENABLED=false — сообщения пользователям пишутся в лог');
}

const reminderTask = startReminderJob(app.log);

await app.listen({ host: config.HOST, port: config.PORT });

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info(`${signal}: shutting down`);
  try {
    await reminderTask.stop();
    await bot?.stop();
    await app.close();
  } finally {
    sqlite.close();
    process.exit(0);
  }
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
