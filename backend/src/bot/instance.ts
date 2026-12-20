import type { Bot } from 'grammy';
import { config } from '../config.js';

/**
 * Единственный экземпляр бота на процесс. null — BOT_ENABLED=false (локальная разработка):
 * тогда все сообщения пишутся в лог вместо отправки.
 */
let bot: Bot | null = null;
let username: string | undefined = config.BOT_USERNAME || undefined;

export function setBot(instance: Bot | null): void {
  bot = instance;
  if (instance?.isInited()) username = instance.botInfo.username;
}

export function getBot(): Bot | null {
  return bot;
}

/**
 * Ссылка, открывающая Mini App прямо в Telegram (работает и в группах, где web_app-кнопки запрещены).
 *  - APP_NAME задан  → https://t.me/<bot>/<app>   (Mini App, созданная через /newapp в BotFather)
 *  - иначе           → https://t.me/<bot>?startapp (Main Mini App бота: BotFather → Bot Settings → Configure Mini App)
 */
export function miniAppLink(startParam?: string): string {
  if (!username) return config.WEBAPP_URL;
  const base = config.APP_NAME ? `https://t.me/${username}/${config.APP_NAME}` : `https://t.me/${username}`;
  const param = startParam ? `startapp=${encodeURIComponent(startParam)}` : 'startapp';
  return `${base}?${param}`;
}

/** Ссылка на Mini App без параметра — фронтенд добавляет ?startapp=class_<id>. */
export function miniAppBase(): string {
  if (!username) return config.WEBAPP_URL;
  return config.APP_NAME ? `https://t.me/${username}/${config.APP_NAME}` : `https://t.me/${username}`;
}

/** @username бота (из BOT_USERNAME или getMe при старте). */
export function botUsername(): string | undefined {
  return username;
}

/** Deep link в личку бота: https://t.me/<bot>?start=<payload> */
export function botStartLink(payload: string): string | null {
  return username ? `https://t.me/${username}?start=${encodeURIComponent(payload)}` : null;
}
