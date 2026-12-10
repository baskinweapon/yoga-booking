// PM2: один процесс (fork) — API + бот + cron вместе.
// Не увеличивайте instances: SQLite и cron рассчитаны на одного писателя.
module.exports = {
  apps: [
    {
      name: 'yoga-backend',
      cwd: '/opt/yoga-booking/backend',
      script: 'dist/index.js',
      node_args: '--env-file=.env',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '250M',
      kill_timeout: 10000, // время на graceful shutdown (bot.stop, fastify.close, sqlite.close)
      time: true,
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
