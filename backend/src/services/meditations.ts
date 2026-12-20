/**
 * Медитации с йогом. Сессия начинается на сервере (время старта — серверное),
 * засчитывается, только если с начала прошло не меньше запланированного.
 * В практику (уровень йога) идёт не больше одной медитации в день студии.
 */
import { and, asc, count, eq, isNotNull, sum } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { meditations } from '../db/schema.js';
import { notFound, validation } from '../lib/errors.js';
import { addDays, todayLocal, utcToLocalDate } from '../lib/time.js';

export const MEDITATION_MIN_SEC = 60;
export const MEDITATION_MAX_SEC = 60 * 60;
/** Допуск на расхождение часов телефона и сервера */
const GRACE_MS = 3_000;

export function startMeditation(userId: number, track: string, plannedSec: number, now = Date.now()) {
  if (!Number.isInteger(plannedSec) || plannedSec < MEDITATION_MIN_SEC || plannedSec > MEDITATION_MAX_SEC)
    throw validation('plannedSec out of range');
  const row = db
    .insert(meditations)
    .values({ userId, track, plannedSec, startedAt: new Date(now) })
    .returning({ id: meditations.id })
    .get();
  return { id: row.id, startedAt: new Date(now).toISOString() };
}

/** counted — медитация впервые за этот день пошла в практику */
export function finishMeditation(userId: number, id: number, now = Date.now()): { counted: boolean } {
  const m = db
    .select()
    .from(meditations)
    .where(and(eq(meditations.id, id), eq(meditations.userId, userId)))
    .get();
  if (!m) throw notFound('Meditation not found');
  if (m.finishedAt) return { counted: false };
  if (now - m.startedAt.getTime() + GRACE_MS < m.plannedSec * 1000) throw validation('Meditation is not over yet');
  const day = utcToLocalDate(new Date(now), config.STUDIO_TZ);
  const already = db
    .select({ n: count() })
    .from(meditations)
    .where(and(eq(meditations.userId, userId), eq(meditations.day, day)))
    .get();
  db.update(meditations).set({ finishedAt: new Date(now), day }).where(eq(meditations.id, id)).run();
  return { counted: (already?.n ?? 0) === 0 };
}

export interface MeditationStats {
  /** Дни с законченной медитацией (идут в практику) */
  days: number;
  /** Всего минут */
  minutes: number;
  /** Серия: дни подряд по сегодня; если сегодня ещё не медитировал — по вчера (серия не сгорает до конца дня) */
  streak: number;
  /** Лучшая серия за всё время */
  bestStreak: number;
  /** Минуты по дням за последние 7 дней студии, от старого к сегодня */
  week: number[];
}

/** Статистика законченных медитаций; дни — по часовому поясу студии. */
export function meditationStats(userId: number, now = new Date()): MeditationStats {
  const rows = db
    .select({ day: meditations.day, sec: sum(meditations.plannedSec) })
    .from(meditations)
    .where(and(eq(meditations.userId, userId), isNotNull(meditations.finishedAt), isNotNull(meditations.day)))
    .groupBy(meditations.day)
    .orderBy(asc(meditations.day))
    .all();
  const byDay = new Map(rows.map((r) => [r.day as string, Number(r.sec ?? 0)]));
  const totalSec = [...byDay.values()].reduce((a, b) => a + b, 0);

  let bestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const r of rows) {
    const day = r.day as string;
    run = prev && addDays(prev, 1) === day ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    prev = day;
  }

  const today = todayLocal(config.STUDIO_TZ, now);
  let cursor = byDay.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (byDay.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }

  const week = Array.from({ length: 7 }, (_, i) => Math.round((byDay.get(addDays(today, i - 6)) ?? 0) / 60));
  return { days: byDay.size, minutes: Math.round(totalSec / 60), streak, bestStreak, week };
}
