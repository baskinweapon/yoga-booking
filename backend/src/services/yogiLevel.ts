/**
 * Уровень йога и сообщение бота, когда он вырос.
 * Формула та же, что во фронтенде (frontend/src/features/yogi/level.ts): порог уровня L — (L−1)·L/2 практик,
 * практики = посещённые занятия + дни с законченной медитацией.
 *
 * Уровень растёт без события: занятие «засчитывается», когда закончилось. Поэтому проверяем
 * по крону (тех, у кого недавно закончилось занятие) и сразу после медитации.
 */
import { and, eq, gt, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { InlineKeyboard } from 'grammy';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, meditations, users } from '../db/schema.js';
import { sendToUser, type SendResult } from '../bot/notify.js';
import { practiceStats } from './bookings.js';
import { meditationStats } from './meditations.js';

export const practicesFor = (level: number) => ((level - 1) * level) / 2;

export function levelFor(practices: number): number {
  let level = 1;
  while (practicesFor(level + 1) <= practices) level++;
  return level;
}

export function yogiProgress(userId: number, now = Date.now()) {
  const practices = practiceStats(userId, now).attended + meditationStats(userId).days;
  return { practices, level: levelFor(practices) };
}

/** Ссылка в приложение сразу на вкладку «Йог» */
export function yogiTabUrl() {
  const u = new URL(config.WEBAPP_URL);
  u.searchParams.set('tab', 'yogi');
  return u.toString();
}

/**
 * Проверить уровень и написать, если он вырос с прошлого сообщения.
 * Старые пользователи (ещё не проверялись) — только запоминаем уровень, без сообщения.
 */
/** Проверки в процессе (крон и конец медитации могут совпасть — не пишем дважды) */
const inFlight = new Set<number>();

export async function checkYogiLevel(userId: number, now = Date.now()): Promise<'sent' | 'init' | 'none' | SendResult> {
  if (inFlight.has(userId)) return 'none';
  inFlight.add(userId);
  try {
    return await checkOnce(userId, now);
  } finally {
    inFlight.delete(userId);
  }
}

async function checkOnce(userId: number, now: number): Promise<'sent' | 'init' | 'none' | SendResult> {
  const u = db.select({ notified: users.yogiLevelNotified }).from(users).where(eq(users.id, userId)).get();
  if (!u) return 'none';
  const { level, practices } = yogiProgress(userId, now);
  const save = () => db.update(users).set({ yogiLevelNotified: level }).where(eq(users.id, userId)).run();
  if (u.notified === null) {
    save();
    return 'init';
  }
  if (level <= u.notified) return 'none';
  const from = u.notified;
  const result = await sendToUser(userId, (m) => {
    const unlocked: string[] = [];
    for (let l = from + 1; l <= level; l++) if (m.dm.yogiRewards[l]) unlocked.push(m.dm.yogiRewards[l]!);
    return {
      html: m.dm.yogiLevelUp(level, unlocked, practices),
      keyboard: new InlineKeyboard().webApp(m.buttons.openMyYogi, yogiTabUrl()),
    };
  });
  // временная ошибка — повторим в следующий проход; иначе (доставлено, бот заблокирован) — запоминаем
  if (result !== 'failed') save();
  return result;
}

/** Старые пользователи — запомнить текущий уровень без сообщений (один раз после выкатки) */
export function initYogiLevels(now = Date.now()) {
  const rows = db.select({ id: users.id }).from(users).where(isNull(users.yogiLevelNotified)).all();
  for (const { id } of rows) {
    db.update(users).set({ yogiLevelNotified: yogiProgress(id, now).level }).where(eq(users.id, id)).run();
  }
  return rows.length;
}

/** Проход крона: у кого за последние 2 суток закончилось занятие или медитация */
export async function runYogiLevelPass(now = Date.now()): Promise<number> {
  const since = now - 2 * 86_400_000;
  const fromClasses = db
    .selectDistinct({ id: bookings.userId })
    .from(bookings)
    .innerJoin(classes, eq(bookings.classId, classes.id))
    .where(
      and(
        eq(bookings.status, 'active'),
        eq(classes.status, 'scheduled'),
        sql`${classes.startsAt} + ${classes.durationMin} * 60000 > ${since}`,
        sql`${classes.startsAt} + ${classes.durationMin} * 60000 <= ${now}`,
      ),
    )
    .all();
  const fromMeditation = db
    .selectDistinct({ id: meditations.userId })
    .from(meditations)
    .where(and(isNotNull(meditations.finishedAt), gt(meditations.finishedAt, new Date(since)), lte(meditations.finishedAt, new Date(now))))
    .all();
  const ids = new Set([...fromClasses, ...fromMeditation].map((r) => r.id));
  let sent = 0;
  for (const id of ids) {
    if ((await checkYogiLevel(id, now)) === 'sent') sent++;
  }
  return sent;
}
