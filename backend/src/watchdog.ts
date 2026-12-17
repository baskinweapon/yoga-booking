/**
 * Сторож — отдельный процесс PM2 (yoga-watchdog). Раз в минуту спрашивает /health сервера.
 * 3 неудачи подряд → тревога админу и `pm2 restart yoga-backend`. Не больше 3 перезапусков в час,
 * дальше — одно сообщение «не поднимается, нужна помощь». Когда сервер оживает — «снова работает».
 * Ловит то, чего не видит PM2: процесс жив, но завис, или бот перестал получать сообщения.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from './config.js';
import { escapeHtml, noteCrash, reasonText, sendAlert } from './lib/alerts.js';
import { initialState, step, type Reason } from './lib/watchdogLogic.js';

const run = promisify(execFile);
const url = config.WATCHDOG_URL || `http://127.0.0.1:${config.PORT}/health`;
const everyMs = config.WATCHDOG_INTERVAL_SEC * 1000;
const state = initialState(Date.now(), 90_000);

async function probe(): Promise<{ ok: boolean; reason: Reason }> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (res.ok) return { ok: true, reason: 'noResponse' };
    const body = (await res.json().catch(() => ({}))) as { db?: boolean; bot?: string };
    return { ok: false, reason: body.db === false ? 'dbDown' : body.bot === 'stale' ? 'botDown' : 'noResponse' };
  } catch {
    return { ok: false, reason: 'noResponse' };
  }
}

async function restartBackend() {
  // PM2 лежит рядом с node (/opt/node24/bin) — берём из PATH процесса
  try {
    await run('pm2', ['restart', config.WATCHDOG_PM2_APP], { timeout: 60_000 });
    console.log(`watchdog: pm2 restart ${config.WATCHDOG_PM2_APP} done`);
  } catch (err) {
    console.error('watchdog: pm2 restart failed', (err as Error).message);
  }
}

async function tick() {
  const { ok, reason } = await probe();
  const action = step(state, ok, reason, Date.now());
  switch (action.type) {
    case 'restart':
      console.warn(`watchdog: unhealthy (${action.reason}) — restarting`);
      await sendAlert((t) => t.restarting(escapeHtml(reasonText(t, action.reason)), action.downMs));
      noteCrash('watchdog', action.reason); // новый процесс не будет дублировать сообщение
      await restartBackend();
      break;
    case 'stuck':
      console.error('watchdog: backend does not recover');
      await sendAlert((t) => t.stuck(action.restarts));
      break;
    case 'recovered':
      console.log('watchdog: backend recovered');
      await sendAlert((t) => t.recovered(action.downMs));
      break;
  }
}

console.log(`watchdog: checking ${url} every ${config.WATCHDOG_INTERVAL_SEC}s`);
let busy = false;
setInterval(() => {
  if (busy) return;
  busy = true;
  tick()
    .catch((err) => console.error('watchdog tick failed', err))
    .finally(() => (busy = false));
}, everyMs);
