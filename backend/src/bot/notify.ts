import { eq } from 'drizzle-orm';
import { GrammyError, InlineKeyboard, type Bot } from 'grammy';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, styles, teachers } from '../db/schema.js';
import { formatHuman } from '../lib/time.js';
import { markConfirmationSent } from '../services/bookings.js';
import { getUser, setCanMessage } from '../services/users.js';

let bot: Bot | null = null;
export function setNotifyBot(instance: Bot | null) {
  bot = instance;
}

/** sent — доставлено; blocked — бот не может писать этому человеку; failed — временная ошибка */
export type SendResult = 'sent' | 'blocked' | 'failed' | 'skipped';

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const openAppKeyboard = (text = 'Открыть расписание') =>
  new InlineKeyboard().webApp(text, config.WEBAPP_URL);

export async function sendToUser(userId: number, html: string, withAppButton = true): Promise<SendResult> {
  const user = getUser(userId);
  if (!user?.canMessage) return 'skipped';

  if (!bot) {
    console.info(`[notify → ${userId}]\n${html}\n`);
    return 'sent';
  }

  try {
    await bot.api.sendMessage(userId, html, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(withAppButton ? { reply_markup: openAppKeyboard() } : {}),
    });
    return 'sent';
  } catch (err) {
    if (err instanceof GrammyError && (err.error_code === 403 || err.error_code === 400)) {
      // Пользователь заблокировал бота или ни разу его не запускал.
      setCanMessage(userId, false);
      return 'blocked';
    }
    console.error('sendMessage failed', err);
    return 'failed';
  }
}

interface ClassInfo {
  name: string;
  teacher: string;
  startsAt: Date;
  location: string | null;
}

function loadClassInfo(classId: number): ClassInfo | undefined {
  const row = db
    .select({ c: classes, s: styles, t: teachers })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .where(eq(classes.id, classId))
    .get();
  if (!row) return undefined;
  return { name: row.c.title ?? row.s.name, teacher: row.t.name, startsAt: row.c.startsAt, location: row.c.location };
}

export function classBlock(info: ClassInfo): string {
  const lines = [
    `<b>${escapeHtml(info.name)}</b>`,
    `🗓 ${escapeHtml(formatHuman(info.startsAt, config.STUDIO_TZ))}`,
    `🧘 ${escapeHtml(info.teacher)}`,
  ];
  if (info.location) lines.push(`📍 ${escapeHtml(info.location)}`);
  return lines.join('\n');
}

export async function notifyBookingConfirmed(bookingId: number): Promise<void> {
  const booking = db.select().from(bookings).where(eq(bookings.id, bookingId)).get();
  if (!booking) return;
  const info = loadClassInfo(booking.classId);
  if (!info) return;

  const result = await sendToUser(booking.userId, `✨ Вы записаны!\n\n${classBlock(info)}\n\nНапомним за 2 часа до начала.`);
  if (result === 'sent') markConfirmationSent(bookingId);
}

export async function notifyReminder(userId: number, classId: number): Promise<SendResult> {
  const info = loadClassInfo(classId);
  if (!info) return 'skipped';
  const minutes = Math.max(1, Math.round((info.startsAt.getTime() - Date.now()) / 60_000));
  const when = minutes >= 90 ? `через ${Math.round(minutes / 60)} ч` : `через ${minutes} мин`;
  return sendToUser(userId, `⏰ Напоминаем: занятие ${when}\n\n${classBlock(info)}\n\nВозьмите воду и удобную одежду 🌿`);
}

async function sendMany(userIds: number[], html: string) {
  for (const id of userIds) {
    await sendToUser(id, html);
    await new Promise((r) => setTimeout(r, 40)); // лимит Telegram ~30 сообщений/с
  }
}

export async function notifyClassCancelled(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  const row = db.select({ reason: classes.cancelReason }).from(classes).where(eq(classes.id, classId)).get();
  const reason = row?.reason ? `\nПричина: ${escapeHtml(row.reason)}` : '';
  await sendMany(userIds, `🍂 Занятие отменено\n\n${classBlock(info)}${reason}\n\nПросим прощения! Выберите другое время в расписании.`);
}

export async function notifyClassRescheduled(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendMany(userIds, `🔄 Занятие перенесено — новое время:\n\n${classBlock(info)}\n\nЕсли не получается прийти, отмените запись в приложении.`);
}
