import type { AsanaDto, AsanaLevel } from '@yoga/shared';
import { desc, eq } from 'drizzle-orm';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { bookButton, postPhoto, postText } from '../bot/group.js';
import { escapeHtml } from '../bot/notify.js';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { asanas, teachers, users, type Asana } from '../db/schema.js';
import { AppError, notFound } from '../lib/errors.js';
import type { Actor } from '../middleware/auth.js';
import { displayName } from './users.js';

export interface AsanaFields {
  nameEn: string;
  nameSanskrit: string;
  description: string;
  alignmentTips: string[];
  level: AsanaLevel | null;
  imageFile: string | null;
}

const LEVEL_LABEL: Record<AsanaLevel, string> = {
  beginner: 'Beginner friendly',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

export const imagePath = (file: string) => join(config.uploadsDir, file);

const splitTips = (raw: string) =>
  raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

export const toAsanaDto = (a: Asana): AsanaDto => ({
  id: a.id,
  nameEn: a.nameEn,
  nameSanskrit: a.nameSanskrit,
  description: a.description,
  alignmentTips: splitTips(a.alignmentTips),
  level: a.level,
  imageUrl: a.imageFile ? `${config.publicUrl}/uploads/${encodeURIComponent(a.imageFile)}` : null,
  createdAt: a.createdAt.toISOString(),
});

export function listAsanas(): AsanaDto[] {
  return db.select().from(asanas).orderBy(desc(asanas.createdAt), desc(asanas.id)).all().map(toAsanaDto);
}

export function getAsana(id: number): Asana {
  const row = db.select().from(asanas).where(eq(asanas.id, id)).get();
  if (!row) throw notFound('Asana not found');
  return row;
}

export function createAsana(input: AsanaFields, adminId: number): Asana {
  return db
    .insert(asanas)
    .values({
      nameEn: input.nameEn,
      nameSanskrit: input.nameSanskrit,
      description: input.description,
      alignmentTips: input.alignmentTips.join('\n'),
      level: input.level,
      imageFile: input.imageFile,
      createdBy: adminId,
    })
    .returning()
    .get();
}

/** Удалять и перепубликовывать может автор или admin. */
export function assertCanManageAsana(a: Asana, actor: Actor): void {
  if (actor.role !== 'admin' && a.createdBy !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'You can only manage poses you shared.');
  }
}

export async function deleteAsana(id: number, actor: Actor): Promise<void> {
  const row = getAsana(id);
  assertCanManageAsana(row, actor);
  db.delete(asanas).where(eq(asanas.id, id)).run();
  if (row.imageFile) await unlink(imagePath(row.imageFile)).catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/* Пост в Asana Lab                                                    */
/* ------------------------------------------------------------------ */

function header(a: Asana): string {
  const level = a.level ? ` · ${LEVEL_LABEL[a.level]}` : '';
  return `🧘 <b>${escapeHtml(a.nameEn)}</b>\n<i>${escapeHtml(a.nameSanskrit)}</i>${level}`;
}

/** Имя автора для подписи поста: карточка преподавателя или имя в Telegram. */
export function authorName(userId: number | null): string | null {
  if (!userId) return null;
  const t = db.select({ name: teachers.name }).from(teachers).where(eq(teachers.telegramId, userId)).get();
  if (t) return t.name;
  const u = db.select().from(users).where(eq(users.id, userId)).get();
  return u ? displayName(u) : null;
}

export function asanaPostHtml(a: Asana): { full: string; short: string } {
  const tips = splitTips(a.alignmentTips);
  const author = authorName(a.createdBy);
  const byline = author ? `🪷 <i>Shared by ${escapeHtml(author)}</i>\n` : '';
  const parts = [header(a), escapeHtml(a.description)];
  if (tips.length) {
    parts.push(`<b>Alignment tips</b>\n${tips.map((t) => `• ${escapeHtml(t)}`).join('\n')}`);
  }
  parts.push(`${byline}#AsanaLab`);
  return { full: parts.join('\n\n'), short: `${header(a)}\n\n${byline}#AsanaLab` };
}

/** Публикует асану в топик Asana Lab и сохраняет message_id. */
export async function publishAsana(a: Asana, override?: { chatId: number; threadId?: number }): Promise<number> {
  const { full, short } = asanaPostHtml(a);
  const keyboard = bookButton('Practice it with us ✨');
  const messageId = a.imageFile
    ? await postPhoto('asanas', imagePath(a.imageFile), full, short, keyboard, override)
    : await postText('asanas', full, keyboard, override);
  if (!override && messageId) {
    db.update(asanas).set({ postMessageId: messageId }).where(eq(asanas.id, a.id)).run();
  }
  return messageId;
}
