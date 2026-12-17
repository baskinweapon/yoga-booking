/** Живость процесса для /health и сторожа: база отвечает, бот получает обновления от Telegram. */
import { config } from '../config.js';
import { sqlite } from '../db/client.js';

/** Long polling: getUpdates возвращается минимум раз в ~30 с даже без сообщений */
export const BOT_STALE_MS = 120_000;

let lastPollAt = 0;
let botRunning = false;

export const markPoll = () => {
  lastPollAt = Date.now();
};
export const setBotRunning = (on: boolean) => {
  botRunning = on;
  if (on) markPoll();
};

export interface Health {
  ok: boolean;
  uptimeSec: number;
  db: boolean;
  bot: 'off' | 'ok' | 'stale';
}

export function health(now = Date.now()): Health {
  let db = false;
  try {
    db = sqlite.prepare('select 1 as x').get() !== undefined;
  } catch {
    db = false;
  }
  const bot: Health['bot'] = !config.BOT_ENABLED ? 'off' : botRunning && now - lastPollAt < BOT_STALE_MS ? 'ok' : 'stale';
  return { ok: db && bot !== 'stale', uptimeSec: Math.round(process.uptime()), db, bot };
}
