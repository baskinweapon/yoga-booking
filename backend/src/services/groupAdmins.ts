/**
 * Админы Telegram-группы студии (GROUP_CHAT_ID) могут управлять командой: принимать заявки
 * «стать учителем», назначать и снимать учителей, выдавать приглашения.
 * Полные права студии (абонементы, все занятия) — по-прежнему только ADMIN_IDS.
 *
 * Список берётся из getChatAdministrators и кешируется на 10 минут; если Telegram недоступен —
 * остаётся прежний список. Без бота или без группы список пуст.
 */
import { config } from '../config.js';
import { getBot } from '../bot/instance.js';

const TTL_MS = 10 * 60_000;
let cache: { at: number; ids: Set<number> } = { at: 0, ids: new Set() };
let inflight: Promise<void> | null = null;

async function refresh(): Promise<void> {
  const bot = getBot();
  if (!bot || config.GROUP_CHAT_ID === undefined) {
    cache = { at: Date.now(), ids: new Set() };
    return;
  }
  try {
    const admins = await bot.api.getChatAdministrators(config.GROUP_CHAT_ID);
    cache = { at: Date.now(), ids: new Set(admins.filter((a) => !a.user.is_bot).map((a) => a.user.id)) };
  } catch (err) {
    console.error('getChatAdministrators failed', err);
    cache = { at: Date.now(), ids: cache.ids }; // старый список, повторим через TTL
  }
}

/** Админы группы (без ботов). */
export async function groupAdminIds(): Promise<Set<number>> {
  if (Date.now() - cache.at > TTL_MS) {
    inflight ??= refresh().finally(() => {
      inflight = null;
    });
    await inflight;
  }
  return cache.ids;
}

/** Может управлять командой: админ студии (ADMIN_IDS) или админ группы. */
export async function canManageTeam(userId: number): Promise<boolean> {
  return config.adminIds.has(userId) || (await groupAdminIds()).has(userId);
}

/** Кому слать заявки: админы студии и админы группы. */
export async function teamManagerIds(): Promise<number[]> {
  return [...new Set([...config.adminIds, ...(await groupAdminIds())])];
}

/** Для тестов: задать список админов группы. */
export function setGroupAdminsForTest(ids: number[]): void {
  cache = { at: Date.now() + 365 * 86_400_000, ids: new Set(ids) };
}
