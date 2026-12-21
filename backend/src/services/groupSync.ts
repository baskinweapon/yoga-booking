/**
 * Посты бота в группе не устаревают: раз в 2 минуты бот пересобирает текст
 *  - анонса недели (свободные места, «fully booked», новые и отменённые занятия, погода);
 *  - постов «New class on the schedule» (отмена, новое время или место, остаток мест)
 * и правит сообщение, только если текст изменился.
 *
 * message_id храним в scheduled_posts (без миграции): 'weekly-announcement:<воскресенье>' и 'class-post:<id>'.
 */
import { InlineKeyboard } from 'grammy';
import { and, eq, gte, like } from 'drizzle-orm';
import { schedule, type ScheduledTask } from 'node-cron';
import { bookButton } from '../bot/group.js';
import { getBot } from '../bot/instance.js';
import { classBlock, escapeHtml, loadClassInfo } from '../bot/notify.js';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { classes, scheduledPosts } from '../db/schema.js';
import { addDays, todayLocal } from '../lib/time.js';
import { bookedCountSql } from './mappers.js';
import { buildWeeklyAnnouncement, weeklyCoverUrl } from './shabbatScheduler.js';

type Log = { warn: (o: object | string, m?: string) => void };

const CLASS_PREFIX = 'class-post:';
const WEEKLY_PREFIX = 'weekly-announcement:';

/** Последний отправленный текст каждого поста — чтобы не дёргать Telegram без изменений */
const lastText = new Map<string, string>();

export function rememberClassPost(classId: number, messageId: number): void {
  if (!messageId) return;
  db.insert(scheduledPosts)
    .values({ key: `${CLASS_PREFIX}${classId}`, sentAt: new Date(), messageId })
    .onConflictDoUpdate({ target: scheduledPosts.key, set: { messageId, sentAt: new Date() } })
    .run();
}

/** Текст поста о занятии в его текущем состоянии; null — занятия больше нет. */
export function classPostState(classId: number): { html: string; open: boolean } | null {
  const row = db
    .select({ c: classes, booked: bookedCountSql })
    .from(classes)
    .where(eq(classes.id, classId))
    .get();
  const info = loadClassInfo(classId);
  if (!row || !info) return null;
  const block = classBlock(info, 'en', { compactLangs: true });
  if (row.c.status === 'cancelled') {
    const reason = row.c.cancelReason ? `\n<i>${escapeHtml(row.c.cancelReason)}</i>` : '';
    return { html: `❌ <b>This class is cancelled</b>${reason}\n\n<s>${block}</s>`, open: false };
  }
  const free = row.c.capacity - row.booked;
  const spots =
    free <= 0 ? '🌿 Fully booked — join the waitlist in the app' : `🌿 ${free} ${free === 1 ? 'spot' : 'spots'} available`;
  return {
    html:
      `✨ <b>New class on the schedule</b>\n\n${block}\n${spots}\n\n` +
      `<i>${escapeHtml(config.STUDIO_NAME)}</i> · save your mat in two taps 👇`,
    open: true,
  };
}

/** «message is not modified» — текст совпал, это не ошибка */
const notModified = (err: unknown) => /not modified/i.test(String((err as Error)?.message ?? err));
/** Сообщение удалили из группы вручную — больше его не трогаем */
const gone = (err: unknown) => /message to edit not found|message can't be edited/i.test(String((err as Error)?.message ?? err));

async function edit(key: string, messageId: number, html: string, keyboard: InlineKeyboard | undefined, cover?: string) {
  if (lastText.get(key) === html) return;
  const bot = getBot();
  if (!bot || config.GROUP_CHAT_ID === undefined) return;
  try {
    await bot.api.editMessageText(config.GROUP_CHAT_ID, messageId, html, {
      parse_mode: 'HTML',
      link_preview_options: cover ? { url: cover, prefer_large_media: true, show_above_text: true } : { is_disabled: true },
      reply_markup: keyboard ?? new InlineKeyboard(),
    });
    lastText.set(key, html);
  } catch (err) {
    if (notModified(err)) {
      lastText.set(key, html);
      return;
    }
    if (gone(err)) {
      db.update(scheduledPosts).set({ messageId: null }).where(eq(scheduledPosts.key, key)).run();
      return;
    }
    throw err;
  }
}

/** Один проход. Экспортирован для тестов. */
export async function syncGroupPosts(log: Log, now = new Date()): Promise<number> {
  let edits = 0;
  const today = todayLocal(config.STUDIO_TZ, now);

  // Анонсы: неделя ещё идёт (воскресенье не раньше чем 6 дней назад)
  const weekly = db
    .select()
    .from(scheduledPosts)
    .where(and(like(scheduledPosts.key, `${WEEKLY_PREFIX}%`), gte(scheduledPosts.key, `${WEEKLY_PREFIX}${addDays(today, -6)}`)))
    .all();
  for (const p of weekly) {
    if (!p.messageId) continue;
    const weekStart = p.key.slice(WEEKLY_PREFIX.length);
    const { html } = buildWeeklyAnnouncement(weekStart, now.getTime(), { showCancelled: true });
    try {
      const before = lastText.get(p.key);
      await edit(p.key, p.messageId, html, bookButton('Book a Class ✨', 'schedule'), weeklyCoverUrl());
      if (before !== lastText.get(p.key)) edits++;
    } catch (err) {
      log.warn({ err }, `weekly post ${weekStart}: edit failed`);
    }
  }

  // Посты о занятиях: пока занятие не прошло (и ещё сутки — чтобы отмена «задним числом» тоже показалась)
  const posts = db.select().from(scheduledPosts).where(like(scheduledPosts.key, `${CLASS_PREFIX}%`)).all();
  for (const p of posts) {
    if (!p.messageId) continue;
    const classId = Number(p.key.slice(CLASS_PREFIX.length));
    const c = db.select({ startsAt: classes.startsAt }).from(classes).where(eq(classes.id, classId)).get();
    if (!c || c.startsAt.getTime() < now.getTime() - 86_400_000) continue;
    const state = classPostState(classId);
    if (!state) continue;
    try {
      const before = lastText.get(p.key);
      await edit(p.key, p.messageId, state.html, state.open ? bookButton('Book This Class ✨', `class_${classId}`) : undefined);
      if (before !== lastText.get(p.key)) edits++;
    } catch (err) {
      log.warn({ err }, `class post ${classId}: edit failed`);
    }
  }
  return edits;
}

export function startGroupSync(log: Log): ScheduledTask | null {
  if (config.GROUP_CHAT_ID === undefined) return null;
  let running = false;
  return schedule('*/2 * * * *', async () => {
    if (running) return;
    running = true;
    try {
      await syncGroupPosts(log);
    } catch (err) {
      log.warn({ err }, 'group sync failed');
    } finally {
      running = false;
    }
  });
}
