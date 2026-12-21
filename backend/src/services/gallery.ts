/**
 * Фото с занятия → альбом в тему Gallery.
 * Учитель (или админ) загружает 1–5 фото в приложении после начала занятия и до 7 дней после;
 * бот публикует их альбомом с подписью: что за занятие, где, с кем и когда. Файлы после отправки удаляются.
 */
import { eq } from 'drizzle-orm';
import { escapeHtml, loadClassInfo } from '../bot/notify.js';
import { miniAppLink } from '../bot/instance.js';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { scheduledPosts } from '../db/schema.js';
import { AppError, notFound, validation } from '../lib/errors.js';
import { formatDayHeading, utcToLocalDate } from '../lib/time.js';
import type { Actor } from '../middleware/auth.js';
import { assertCanManage } from './classes.js';

export const GALLERY_MAX_PHOTOS = 5;
export const GALLERY_NOTE_MAX = 300;
const OPEN_AFTER_DAYS = 7;
/** Не чаще одного альбома на занятие в 2 минуты (двойное нажатие, повтор при плохой сети) */
const COOLDOWN_MS = 2 * 60_000;

/** Можно ли сейчас публиковать фото этого занятия (бросает понятную ошибку). */
export function assertCanPostGallery(classId: number, actor: Actor, now = Date.now()): void {
  const cls = assertCanManage(classId, actor);
  if (cls.status === 'cancelled') throw new AppError(409, 'CLASS_CANCELLED', 'This class has been cancelled');
  if (now < cls.startsAt.getTime()) throw validation('Photos can be shared once the class has started');
  if (now > cls.startsAt.getTime() + cls.durationMin * 60_000 + OPEN_AFTER_DAYS * 86_400_000) {
    throw validation(`Photos can be shared up to ${OPEN_AFTER_DAYS} days after class`);
  }
  const last = db.select().from(scheduledPosts).where(eq(scheduledPosts.key, `gallery:${classId}`)).get();
  if (last && now - last.sentAt.getTime() < COOLDOWN_MS) {
    throw new AppError(409, 'CONFLICT', 'These photos are already on their way — try again in a couple of minutes');
  }
}

export function galleryCaption(classId: number, note: string | null): string {
  const info = loadClassInfo(classId);
  if (!info) throw notFound('Class not found');
  const day = formatDayHeading(utcToLocalDate(info.startsAt, config.STUDIO_TZ));
  const place = info.location
    ? info.mapsUrl
      ? ` · 📍 <a href="${escapeHtml(info.mapsUrl)}">${escapeHtml(info.location)}</a>`
      : ` · 📍 ${escapeHtml(info.location)}`
    : '';
  const lines = [
    `📸 <b>${escapeHtml(info.name)}</b> with ${escapeHtml(info.teacher)}`,
    `${escapeHtml(day)}${place}`,
  ];
  const text = note?.trim() ? `\n<i>${escapeHtml(note.trim().slice(0, GALLERY_NOTE_MAX))}</i>` : '';
  return `${lines.join('\n')}${text}\n\nJoin us next time → <a href="${escapeHtml(miniAppLink('schedule'))}">schedule</a>\n#TheHolyYoga`;
}

export function markGalleryPosted(classId: number, messageId: number, now = new Date()): void {
  db.insert(scheduledPosts)
    .values({ key: `gallery:${classId}`, sentAt: now, messageId })
    .onConflictDoUpdate({ target: scheduledPosts.key, set: { sentAt: now, messageId } })
    .run();
}
