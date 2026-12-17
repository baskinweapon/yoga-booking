/**
 * Медитации с йогом. Сессия начинается на сервере (время старта — серверное),
 * засчитывается, только если с начала прошло не меньше запланированного.
 * В практику (уровень йога) идёт не больше одной медитации в день студии.
 */
import { and, count, countDistinct, eq, isNotNull, sum } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { meditations } from '../db/schema.js';
import { notFound, validation } from '../lib/errors.js';
import { utcToLocalDate } from '../lib/time.js';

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

/** days — дни с законченной медитацией (идут в практику), minutes — всего минут */
export function meditationStats(userId: number): { days: number; minutes: number } {
  const row = db
    .select({ days: countDistinct(meditations.day), sec: sum(meditations.plannedSec) })
    .from(meditations)
    .where(and(eq(meditations.userId, userId), isNotNull(meditations.finishedAt)))
    .get();
  return { days: row?.days ?? 0, minutes: Math.round(Number(row?.sec ?? 0) / 60) };
}
