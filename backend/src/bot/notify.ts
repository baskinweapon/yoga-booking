/**
 * Личные сообщения пользователям: подтверждения, напоминания, отмены.
 * Все тексты — на английском, в тоне премиальной студии.
 */
import { eq } from 'drizzle-orm';
import { GrammyError, InlineKeyboard } from 'grammy';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, locations, styles, teachers } from '../db/schema.js';
import { formatHuman } from '../lib/time.js';
import { mapsHref } from '../services/locations.js';
import { reminderCallback } from '../services/reminderActions.js';
import { getUser, setCanMessage } from '../services/users.js';
import { getBot } from './instance.js';

/** sent — доставлено; blocked — бот не может писать этому человеку; failed — временная ошибка */
export type SendResult = 'sent' | 'blocked' | 'failed' | 'skipped';

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** web_app-кнопка — только для личных чатов. */
export const openAppKeyboard = (text = 'Open Schedule') => new InlineKeyboard().webApp(text, config.WEBAPP_URL);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function sendToUser(
  userId: number,
  html: string,
  buttonText = 'Open Schedule',
  keyboard?: InlineKeyboard,
): Promise<SendResult> {
  const user = getUser(userId);
  if (!user?.canMessage) return 'skipped';

  const bot = getBot();
  if (!bot) {
    const buttons = (keyboard ?? openAppKeyboard(buttonText)).inline_keyboard.flat().map((b) => `[${b.text}]`).join(' ');
    console.info(`[dm → ${userId}]\n${html}\n${buttons}\n`);
    return 'sent';
  }

  try {
    await bot.api.sendMessage(userId, html, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: keyboard ?? openAppKeyboard(buttonText),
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

export interface ClassInfo {
  name: string;
  teacher: string;
  startsAt: Date;
  durationMin: number;
  location: string | null;
  /** Ссылка на карту (есть у локаций из справочника) */
  mapsUrl?: string | null;
  address?: string | null;
  notes?: string | null;
}

export function loadClassInfo(classId: number): ClassInfo | undefined {
  const row = db
    .select({ c: classes, s: styles, t: teachers, l: locations })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .leftJoin(locations, eq(classes.locationId, locations.id))
    .where(eq(classes.id, classId))
    .get();
  if (!row) return undefined;
  return {
    name: row.c.title ?? row.s.name,
    teacher: row.t.name,
    startsAt: row.c.startsAt,
    durationMin: row.c.durationMin,
    location: row.l?.name ?? row.c.location,
    mapsUrl: row.l ? mapsHref(row.l) : null,
    address: row.l?.address ?? null,
    notes: row.l?.notes ?? null,
  };
}

const escapeAttr = (s: string) => escapeHtml(s).replace(/"/g, '&quot;');

/** «📍 Gordon Beach» — со ссылкой на Google Maps, если она есть. */
export function placeLine(info: Pick<ClassInfo, 'location' | 'mapsUrl'>): string | null {
  if (!info.location) return null;
  const name = escapeHtml(info.location);
  return info.mapsUrl ? `📍 <a href="${escapeAttr(info.mapsUrl)}">${name}</a>` : `📍 ${name}`;
}

export function classBlock(info: ClassInfo): string {
  const lines = [
    `<b>${escapeHtml(info.name)}</b>`,
    `🗓 ${escapeHtml(formatHuman(info.startsAt, config.STUDIO_TZ))} · ${info.durationMin} min`,
    `🧘 with ${escapeHtml(info.teacher)}`,
  ];
  const place = placeLine(info);
  if (place) lines.push(info.address ? `${place} · ${escapeHtml(info.address)}` : place);
  if (info.notes) lines.push(`<i>${escapeHtml(info.notes)}</i>`);
  return lines.join('\n');
}

function reminderLeadText(): string {
  const m = config.REMINDER_MINUTES_BEFORE;
  if (m % 60 === 0) return m === 60 ? '1 hour' : `${m / 60} hours`;
  return `${m} minutes`;
}

/* ------------------------------------------------------------------ */

export async function notifyBookingConfirmed(bookingId: number): Promise<void> {
  const booking = db.select().from(bookings).where(eq(bookings.id, bookingId)).get();
  if (!booking) return;
  const info = loadClassInfo(booking.classId);
  if (!info) return;

  const result = await sendToUser(
    booking.userId,
    `✨ <b>You're booked in!</b>\n\n${classBlock(info)}\n\n` +
      `We'll send you a gentle reminder ${reminderLeadText()} before class. See you on the mat 🌿`,
    'View My Bookings',
  );
  if (result === 'sent') {
    db.update(bookings).set({ confirmationSentAt: new Date() }).where(eq(bookings.id, bookingId)).run();
  }
}

export async function notifyBookingCancelled(userId: number, classId: number): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendToUser(
    userId,
    `🍃 <b>Your spot has been released</b>\n\n${classBlock(info)}\n\n` +
      `No worries — life happens. We hope to see you at another class soon.`,
    'Find Another Class',
  );
}

/**
 * Кнопки напоминания. confirmed — ученик уже нажал «I'm coming»; askRelease — шаг «точно освободить место?».
 * Нажатия обрабатывает bot.ts (services/reminderActions.ts).
 */
export function reminderKeyboard(bookingId: number, state: { confirmed?: boolean; askRelease?: boolean } = {}): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (state.askRelease) {
    kb.text('Yes, release my spot', reminderCallback('yes', bookingId)).text('Keep my spot', reminderCallback('keep', bookingId));
  } else if (state.confirmed) {
    kb.text("✓ You're coming", reminderCallback('ok', bookingId)).text("Can't make it", reminderCallback('no', bookingId));
  } else {
    kb.text("I'm coming 🙏", reminderCallback('ok', bookingId)).text("Can't make it", reminderCallback('no', bookingId));
  }
  return kb.row().webApp('Manage Booking', config.WEBAPP_URL);
}

export async function notifyReminder(userId: number, classId: number, bookingId?: number): Promise<SendResult> {
  const info = loadClassInfo(classId);
  if (!info) return 'skipped';
  const minutes = Math.max(1, Math.round((info.startsAt.getTime() - Date.now()) / 60_000));
  const when = minutes >= 90 ? `in about ${Math.round(minutes / 60)} hours` : `in ${minutes} minutes`;
  return sendToUser(
    userId,
    `🌤 <b>Gentle reminder — your class starts ${when}</b>\n\n${classBlock(info)}\n\n` +
      `Bring water, arrive a few minutes early to settle in, and leave the rest to us. ` +
      (bookingId
        ? `Tap <b>I'm coming</b> so your teacher knows — or free up your spot if plans changed, so someone from the waitlist can join.`
        : `Can't make it? Free up your spot so someone else can join 🙏`),
    'Manage Booking',
    bookingId ? reminderKeyboard(bookingId) : undefined,
  );
}

async function sendMany(userIds: number[], html: string, buttonText?: string) {
  for (const id of userIds) {
    await sendToUser(id, html, buttonText);
    await sleep(40); // лимит Telegram ~30 сообщений/с
  }
}

export async function notifyClassCancelled(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  const row = db.select({ reason: classes.cancelReason }).from(classes).where(eq(classes.id, classId)).get();
  const reason = row?.reason ? `\n\n<i>${escapeHtml(row.reason)}</i>` : '';
  await sendMany(
    userIds,
    `🍂 <b>Class cancelled</b>\n\n${classBlock(info)}${reason}\n\n` +
      `We're truly sorry for the change. Pick another time in the schedule — your mat is waiting.`,
    'Find Another Class',
  );
}

export async function notifyClassRescheduled(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendMany(
    userIds,
    `🔄 <b>Your class has a new time</b>\n\n${classBlock(info)}\n\n` +
      `You're still booked in. If the new time doesn't work for you, free up your spot in the app.`,
    'Manage Booking',
  );
}

/** Лист ожидания: место освободилось и человек записан автоматически. */
export async function notifyWaitlistBooked(userId: number, classId: number): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendToUser(
    userId,
    `🎉 <b>A spot opened up — you're in!</b>\n\n${classBlock(info)}\n\n` +
      `You were next on the waitlist, so we booked you automatically. ` +
      `Can't make it after all? Release the spot in the app so the next person can join 🙏`,
    'Manage Booking',
  );
}

/** Лист ожидания перед самым занятием: место свободно, записывается тот, кто успел. */
export async function notifySpotOpen(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendMany(
    userIds,
    `✨ <b>A spot just opened</b>\n\n${classBlock(info)}\n\n` +
      `The class starts soon, so the spot goes to whoever books first. Want it? Tap below 🌿`,
    'Book Now',
  );
}

/** Приветствие нового преподавателя (после выдачи роли или инвайта). */
export async function notifyTeacherWelcome(userId: number): Promise<void> {
  await sendToUser(
    userId,
    `🪷 <b>Welcome to the ${escapeHtml(config.STUDIO_NAME)} teaching team!</b>\n\n` +
      `Your <b>Teacher Studio</b> is now open in the app: add classes at your favourite beaches, parks and studios, ` +
      `see who's coming, and share pose breakdowns with the Asana Lab.\n\nWe're so glad you're here 🤍`,
    'Open Teacher Studio',
  );
}
