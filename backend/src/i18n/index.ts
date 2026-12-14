/**
 * Локализация сообщений бота. Английский — исходник; ru/he обязаны иметь те же ключи (тип Messages).
 * Посты в группу остаются на английском (смешанная аудитория) — там только компактный языковой тег.
 */
import { LANGS, type Lang } from '../db/schema.js';
import { en } from './en.js';
import { he } from './he.js';
import { ru } from './ru.js';
import type { Messages } from './types.js';

export type { Messages, ReminderToast } from './types.js';
export { plural } from './plural.js';

export const messages: Record<Lang, Messages> = { en, ru, he };

export const t = (lang: Lang): Messages => messages[lang];

/** Локаль для дат и времени в сообщениях. */
export type DateLocale = 'en-GB' | 'ru-RU' | 'he-IL';
export const DATE_LOCALES: Record<Lang, DateLocale> = { en: 'en-GB', ru: 'ru-RU', he: 'he-IL' };

/** Названия языков на самих языках. */
export const LANG_NATIVE: Record<Lang, string> = { en: 'English', he: 'עברית', ru: 'Русский' };

/** Языки занятия в каноническом порядке; null — если занятие только на английском (или языки не заданы). */
function classLangs(langs: readonly Lang[] | null | undefined): Lang[] | null {
  const list = LANGS.filter((l) => langs?.includes(l));
  if (list.length === 0 || (list.length === 1 && list[0] === 'en')) return null;
  return list;
}

/** «🗣 English · Русский» — для личных сообщений. */
export function langLine(langs: readonly Lang[] | null | undefined): string | null {
  const list = classLangs(langs);
  return list ? `🗣 ${list.map((l) => LANG_NATIVE[l]).join(' · ')}` : null;
}

/** «🗣 EN/HE» — компактный тег для постов в группу. */
export function langTag(langs: readonly Lang[] | null | undefined): string | null {
  const list = classLangs(langs);
  return list ? `🗣 ${list.map((l) => l.toUpperCase()).join('/')}` : null;
}
