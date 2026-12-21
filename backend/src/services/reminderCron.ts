import { refreshWeather } from './weather.js';
import { and, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { schedule } from 'node-cron';
import { notifyFeedbackAsk, notifyReminder, notifyTeacherDigest } from '../bot/notify.js';
import { dueFeedback, markAsked } from './feedback.js';
import { dueDigests, markDigestSent } from './teacherAlerts.js';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes } from '../db/schema.js';
import { runYogiLevelPass } from './yogiLevel.js';

/**
 * Напоминания за REMINDER_MINUTES_BEFORE (по умолчанию 120) минут до занятия.
 * Cron каждые 15 минут → напоминание приходит за ~1ч45м–2ч. Флаг «уже напомнили» — bookings.reminder_sent_at.
 *
 * Один проход: всем активным записям на занятия, которые начнутся в ближайшие
 * REMINDER_MINUTES_BEFORE минут и которым ещё не отправлено напоминание.
 * Кто записался уже внутри этого окна — напоминание не получает (хватает подтверждения).
 */
export async function runReminderPass(now = Date.now()): Promise<number> {
  const windowMs = config.REMINDER_MINUTES_BEFORE * 60_000;

  const due = db
    .select({ bookingId: bookings.id, userId: bookings.userId, classId: bookings.classId })
    .from(bookings)
    .innerJoin(classes, eq(bookings.classId, classes.id))
    .where(
      and(
        eq(bookings.status, 'active'),
        isNull(bookings.reminderSentAt),
        eq(classes.status, 'scheduled'),
        gt(classes.startsAt, new Date(now)),
        lte(classes.startsAt, new Date(now + windowMs)),
        sql`${bookings.createdAt} <= ${classes.startsAt} - ${windowMs}`,
      ),
    )
    .all();

  let sent = 0;
  for (const item of due) {
    const result = await notifyReminder(item.userId, item.classId, item.bookingId);
    // failed — оставляем, повторим через 15 минут; остальное считаем обработанным.
    if (result !== 'failed') {
      db.update(bookings).set({ reminderSentAt: new Date() }).where(eq(bookings.id, item.bookingId)).run();
      if (result === 'sent') sent++;
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  return sent;
}

/** Вечерняя сводка преподавателям на завтра (после DIGEST_HOUR, один раз за вечер). */
export async function runTeacherDigestPass(now = new Date()): Promise<number> {
  const { due, today } = dueDigests(now);
  let sent = 0;
  for (const d of due) {
    const r = await notifyTeacherDigest(d);
    // failed — повторим в следующий проход
    if (r !== 'failed') markDigestSent(d.teacher.id, today);
    if (r === 'sent') sent++;
    await new Promise((res) => setTimeout(res, 40));
  }
  return sent;
}

/** Вопрос «как прошло занятие?» — на следующий день после FEEDBACK_HOUR. */
export async function runFeedbackPass(now = new Date()): Promise<number> {
  let sent = 0;
  for (const item of dueFeedback(now)) {
    // отмечаем до отправки: лучше не спросить, чем спросить дважды
    markAsked(item, now);
    if ((await notifyFeedbackAsk(item.userId, item.classId, item.bookingId)) === 'sent') sent++;
    await new Promise((r) => setTimeout(r, 40));
  }
  return sent;
}

export function startReminderCron(log: { info: (m: string) => void; error: (o: object, m: string) => void }) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // свежий прогноз — до напоминаний, чтобы в них была актуальная погода
      await refreshWeather().catch((err) => log.error({ err }, 'weather refresh failed'));
      const sent = await runReminderPass();
      if (sent) log.info(`Reminders sent: ${sent}`);
      const digests = await runTeacherDigestPass();
      if (digests) log.info(`Teacher digests sent: ${digests}`);
      const asked = await runFeedbackPass();
      if (asked) log.info(`Feedback questions sent: ${asked}`);
      const levels = await runYogiLevelPass();
      if (levels) log.info(`Yogi level-ups sent: ${levels}`);
    } catch (err) {
      log.error({ err }, 'reminder pass failed');
    } finally {
      running = false;
    }
  };

  const task = schedule('*/15 * * * *', tick);
  void tick(); // сразу после старта, чтобы не ждать 15 минут после деплоя
  return task;
}
