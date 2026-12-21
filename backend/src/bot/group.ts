/**
 * Публикации в группу студии (форум с топиками):
 *  - TOPIC_ANNOUNCEMENTS_ID — анонс расписания на неделю;
 *  - TOPIC_ASANAS_ID        — Asana Lab, разборы асан;
 *  - TOPIC_GALLERY_ID       — Gallery, фото с занятий.
 * В группах web_app-кнопки запрещены, поэтому кнопка — обычная URL-ссылка t.me/<bot>/<app>.
 */
import { InlineKeyboard, InputFile } from 'grammy';
import { config } from '../config.js';
import { getBot, miniAppLink } from './instance.js';

export type Topic = 'announcements' | 'asanas' | 'gallery';

/** Telegram: подпись к фото — до 1024 символов, текст сообщения — до 4096. */
export const CAPTION_LIMIT = 1024;
export const MESSAGE_LIMIT = 4096;

export class GroupNotConfiguredError extends Error {}

function topicId(topic: Topic): number | undefined {
  return topic === 'announcements' ? config.TOPIC_ANNOUNCEMENTS_ID : topic === 'asanas' ? config.TOPIC_ASANAS_ID : config.TOPIC_GALLERY_ID;
}

/**
 * Достаточно GROUP_CHAT_ID. TOPIC_*_ID нужны только для групп с темами (форумов):
 * если тема не задана, пост уходит в основной чат группы (или в General).
 */
export function isGroupConfigured(_topic: Topic): boolean {
  return config.GROUP_CHAT_ID !== undefined;
}

export const bookButton = (text = 'Book a Class ✨', startParam?: string) =>
  new InlineKeyboard().url(text, miniAppLink(startParam));

interface Target {
  chatId: number;
  threadId?: number | undefined;
}

function resolveTarget(topic: Topic, override?: Target): Target {
  if (override) return override;
  if (config.GROUP_CHAT_ID === undefined) {
    throw new GroupNotConfiguredError('GROUP_CHAT_ID is not set');
  }
  // Без темы — основной чат группы
  return { chatId: config.GROUP_CHAT_ID, threadId: topicId(topic) };
}

/** Текстовый пост. Возвращает message_id (или 0 в dev без бота). */
export async function postText(
  topic: Topic,
  html: string,
  keyboard?: InlineKeyboard,
  override?: Target,
  /** Картинка над текстом: крупное превью ссылки — так текст не ограничен 1024 символами подписи. */
  coverUrl?: string,
): Promise<number> {
  const target = resolveTarget(topic, override);
  const bot = getBot();
  if (!bot) {
    const cover = coverUrl ? ` cover ${coverUrl}` : '';
    console.info(`[group:${topic} → ${target.chatId}/${target.threadId ?? '-'}${cover}]\n${html}\n`);
    return 0;
  }
  const msg = await bot.api.sendMessage(target.chatId, html, {
    parse_mode: 'HTML',
    link_preview_options: coverUrl
      ? { url: coverUrl, prefer_large_media: true, show_above_text: true }
      : { is_disabled: true },
    ...(target.threadId !== undefined ? { message_thread_id: target.threadId } : {}),
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
  return msg.message_id;
}

/**
 * Пост с фото. Если полный текст не влезает в подпись (1024), фото уходит с короткой подписью,
 * а полный текст — ответом на него в том же топике.
 */
export async function postPhoto(
  topic: Topic,
  photoPath: string,
  fullHtml: string,
  shortHtml: string,
  keyboard?: InlineKeyboard,
  override?: Target,
): Promise<number> {
  const target = resolveTarget(topic, override);
  const fits = plainLength(fullHtml) <= CAPTION_LIMIT;
  const bot = getBot();
  if (!bot) {
    console.info(`[group:${topic} photo ${photoPath} → ${target.chatId}/${target.threadId ?? '-'}]\n${fullHtml}\n`);
    return 0;
  }
  const thread = target.threadId !== undefined ? { message_thread_id: target.threadId } : {};
  const photo = await bot.api.sendPhoto(target.chatId, new InputFile(photoPath), {
    caption: fits ? fullHtml : shortHtml,
    parse_mode: 'HTML',
    ...thread,
    ...(fits && keyboard ? { reply_markup: keyboard } : {}),
  });
  if (!fits) {
    await bot.api.sendMessage(target.chatId, fullHtml, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_parameters: { message_id: photo.message_id },
      ...thread,
      ...(keyboard ? { reply_markup: keyboard } : {}),
    });
  }
  return photo.message_id;
}

/** Альбом из 2–10 фото (или одно фото) с подписью под первым. Возвращает message_id первого. */
export async function postAlbum(topic: Topic, photoPaths: string[], captionHtml: string, override?: Target): Promise<number> {
  const target = resolveTarget(topic, override);
  const bot = getBot();
  if (!bot) {
    console.info(`[group:${topic} album ${photoPaths.length} → ${target.chatId}/${target.threadId ?? '-'}]\n${captionHtml}\n`);
    return 0;
  }
  const thread = target.threadId !== undefined ? { message_thread_id: target.threadId } : {};
  if (photoPaths.length === 1) {
    const m = await bot.api.sendPhoto(target.chatId, new InputFile(photoPaths[0]!), { caption: captionHtml, parse_mode: 'HTML', ...thread });
    return m.message_id;
  }
  const media = photoPaths.map((p, i) => ({
    type: 'photo' as const,
    media: new InputFile(p),
    ...(i === 0 ? { caption: captionHtml, parse_mode: 'HTML' as const } : {}),
  }));
  const msgs = await bot.api.sendMediaGroup(target.chatId, media, thread);
  return msgs[0]?.message_id ?? 0;
}

/** Длина текста так, как её считает Telegram (без HTML-тегов, сущности раскрыты). */
export function plainLength(html: string): number {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&').length;
}
