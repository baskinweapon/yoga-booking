import type { YogiLook } from '@yoga/shared';
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { config } from '../config.js';
import type { TelegramInitUser } from '../lib/init-data.js';
import { db } from '../db/client.js';
import { users, type Lang, type User, type UserRole } from '../db/schema.js';

/**
 * Роль admin выдаётся только через ADMIN_IDS: id из списка всегда admin,
 * а admin, которого убрали из списка, становится обычным учеником.
 */
export function resolveRole(id: number, stored: UserRole): UserRole {
  if (config.adminIds.has(id)) return 'admin';
  return stored === 'admin' ? 'student' : stored;
}

/**
 * Создать или обновить пользователя по данным Telegram.
 * Пишет в БД только если что-то изменилось (запросов много, записей мало).
 */
export function upsertTelegramUser(tg: TelegramInitUser): User {
  const next = {
    firstName: tg.first_name,
    lastName: tg.last_name ?? null,
    username: tg.username ?? null,
    languageCode: tg.language_code ?? null,
    photoUrl: tg.photo_url ?? null,
  };

  const existing = db.select().from(users).where(eq(users.id, tg.id)).get();

  if (!existing) {
    return db
      .insert(users)
      .values({ id: tg.id, ...next, canMessage: tg.allows_write_to_pm === true, role: resolveRole(tg.id, 'student') })
      .returning()
      .get();
  }

  const role = resolveRole(tg.id, existing.role);
  // Бот получает from без photo_url — не затираем фото из initData.
  const photoUrl = next.photoUrl ?? existing.photoUrl;
  const changed =
    existing.firstName !== next.firstName ||
    existing.lastName !== next.lastName ||
    existing.username !== next.username ||
    existing.languageCode !== next.languageCode ||
    existing.photoUrl !== photoUrl ||
    existing.role !== role ||
    (tg.allows_write_to_pm === true && !existing.canMessage);

  if (!changed) return existing;

  return db
    .update(users)
    .set({ ...next, photoUrl, role, ...(tg.allows_write_to_pm === true ? { canMessage: true } : {}) })
    .where(eq(users.id, tg.id))
    .returning()
    .get()!;
}

/** При старте: привести роли admin в БД к ADMIN_IDS. */
export function syncAdminRoles(): void {
  const ids = [...config.adminIds];
  if (ids.length) {
    db.update(users).set({ role: 'admin' }).where(inArray(users.id, ids)).run();
    db.update(users).set({ role: 'student' }).where(and(eq(users.role, 'admin'), notInArray(users.id, ids))).run();
  } else {
    db.update(users).set({ role: 'student' }).where(eq(users.role, 'admin')).run();
  }
}

export function getUser(id: number): User | undefined {
  return db.select().from(users).where(eq(users.id, id)).get();
}

export function setCanMessage(id: number, canMessage: boolean): void {
  db.update(users).set({ canMessage }).where(eq(users.id, id)).run();
}

export const displayName = (u: Pick<User, 'firstName' | 'lastName'>) => [u.firstName, u.lastName].filter(Boolean).join(' ');

/** Язык интерфейса и сообщений бота: выбранный в приложении, иначе по языку Telegram. */
export function userLang(u: Pick<User, 'uiLang' | 'languageCode'> | undefined | null): Lang {
  if (u?.uiLang) return u.uiLang;
  const code = (u?.languageCode ?? '').toLowerCase();
  if (code.startsWith('ru') || code.startsWith('uk') || code.startsWith('be')) return 'ru';
  if (code.startsWith('he') || code.startsWith('iw')) return 'he';
  return 'en';
}

export function setYogiLook(userId: number, look: YogiLook): void {
  db.update(users).set({ yogiLook: look }).where(eq(users.id, userId)).run();
}

export function setUiLang(userId: number, lang: Lang): void {
  db.update(users).set({ uiLang: lang }).where(eq(users.id, userId)).run();
}
