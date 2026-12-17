// PM2: два процесса.
//  yoga-backend  — API + бот + cron вместе. Не увеличивайте instances: SQLite и cron рассчитаны на одного писателя.
//                  Упал — PM2 поднимает сразу (с нарастающей паузой, если падает в цикле); новый процесс пишет админу причину.
//  yoga-watchdog — сторож: раз в минуту /health; завис или бот не получает сообщения → тревога и pm2 restart yoga-backend.
const PATH = `/opt/node24/bin:${process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin'}`;

module.exports = {
  apps: [
    {
      name: 'yoga-backend',
      cwd: '/opt/yoga-booking/backend',
      script: 'dist/index.js',
      node_args: '--env-file=.env',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_memory_restart: '250M',
      exp_backoff_restart_delay: 200, // 0.2 с → 0.3 → … до 15 с при падениях подряд; сброс после 30 с стабильной работы
      kill_timeout: 10000, // время на graceful shutdown (bot.stop, fastify.close, sqlite.close)
      time: true,
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'yoga-watchdog',
      cwd: '/opt/yoga-booking/backend',
      script: 'dist/watchdog.js',
      node_args: '--env-file=.env',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_memory_restart: '150M',
      restart_delay: 5000,
      time: true,
      env: { NODE_ENV: 'production', PATH },
    },
  ],
};
