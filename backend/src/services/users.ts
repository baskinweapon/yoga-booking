import { eq } from 'drizzle-orm';
import type { TelegramInitUser } from '../auth/init-data.js';
import { db } from '../db/client.js';
import { users, type User } from '../db/schema.js';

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
      .values({ id: tg.id, ...next, canMessage: tg.allows_write_to_pm === true })
      .returning()
      .get();
  }

  const changed =
    existing.firstName !== next.firstName ||
    existing.lastName !== next.lastName ||
    existing.username !== next.username ||
    existing.languageCode !== next.languageCode ||
    existing.photoUrl !== next.photoUrl ||
    (tg.allows_write_to_pm === true && !existing.canMessage);

  if (!changed) return existing;

  return db
    .update(users)
    .set({ ...next, ...(tg.allows_write_to_pm === true ? { canMessage: true } : {}) })
    .where(eq(users.id, tg.id))
    .returning()
    .get()!;
}

export function getUser(id: number): User | undefined {
  return db.select().from(users).where(eq(users.id, id)).get();
}

export function setCanMessage(id: number, canMessage: boolean): void {
  db.update(users).set({ canMessage }).where(eq(users.id, id)).run();
}
