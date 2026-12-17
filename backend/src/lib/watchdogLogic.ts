/** Решения сторожа — чистая функция, чтобы тестировать без таймеров и PM2. */

export type Reason = 'noResponse' | 'botDown' | 'dbDown';

export interface WatchState {
  fails: number;
  /** Когда начался простой (первая неудачная проверка) */
  downSince: number | null;
  /** Время перезапусков за последний час */
  restarts: number[];
  /** До этого момента неудачи не считаем: процесс стартует */
  graceUntil: number;
  /** Уже написали «не поднимается» */
  stuckAlerted: boolean;
  /** Уже писали админу о текущем простое (чтобы потом написать «снова работает») */
  alerted: boolean;
}

export const initialState = (now: number, graceMs: number): WatchState => ({
  fails: 0,
  downSince: null,
  restarts: [],
  graceUntil: now + graceMs,
  stuckAlerted: false,
  alerted: false,
});

export type Action =
  | { type: 'none' }
  | { type: 'restart'; reason: Reason; downMs: number }
  | { type: 'stuck'; restarts: number }
  | { type: 'recovered'; downMs: number };

export interface WatchOptions {
  failsToRestart: number;
  maxRestartsPerHour: number;
  graceMs: number;
}

export const DEFAULTS: WatchOptions = { failsToRestart: 3, maxRestartsPerHour: 3, graceMs: 90_000 };

export function step(s: WatchState, ok: boolean, reason: Reason, now: number, o: WatchOptions = DEFAULTS): Action {
  if (ok) {
    const wasDown = s.downSince !== null && s.alerted;
    const downMs = s.downSince !== null ? now - s.downSince : 0;
    s.fails = 0;
    s.downSince = null;
    s.stuckAlerted = false;
    s.alerted = false;
    return wasDown ? { type: 'recovered', downMs } : { type: 'none' };
  }
  s.downSince ??= now;
  if (now < s.graceUntil) return { type: 'none' }; // процесс только что (пере)запущен
  s.fails++;
  if (s.fails < o.failsToRestart) return { type: 'none' };

  s.restarts = s.restarts.filter((t) => now - t < 3_600_000);
  if (s.restarts.length < o.maxRestartsPerHour) {
    s.restarts.push(now);
    s.fails = 0;
    s.graceUntil = now + o.graceMs;
    s.alerted = true;
    return { type: 'restart', reason, downMs: now - s.downSince };
  }
  if (!s.stuckAlerted) {
    s.stuckAlerted = true;
    s.alerted = true;
    return { type: 'stuck', restarts: s.restarts.length };
  }
  return { type: 'none' };
}
