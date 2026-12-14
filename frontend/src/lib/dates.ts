/**
 * Все даты показываем в часовом поясе студии (а не телефона),
 * чтобы «19:00» в приложении совпадало с расписанием на стене.
 * Строки 'YYYY-MM-DD' — календарные дни студии.
 * Подписи (дни недели, месяцы) — на языке интерфейса (i18n/core).
 */
import { currentLocale, translate } from '../i18n/core';
import { common } from '../i18n/common';

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(locale: string, opts: Intl.DateTimeFormatOptions) {
  const key = locale + JSON.stringify(opts);
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, opts);
    cache.set(key, f);
  }
  return f;
}

/** Момент → 'YYYY-MM-DD' в поясе студии */
export const dayKey = (iso: string | Date, tz: string) =>
  fmt('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

export const todayKey = (tz: string) => dayKey(new Date(), tz);

const dayToUtc = (day: string) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
};

export const addDays = (day: string, n: number) => {
  const d = dayToUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** 'Mon' */
export const weekdayShort = (day: string) =>
  fmt(currentLocale(), { timeZone: 'UTC', weekday: 'short' }).format(dayToUtc(day));

/** 12 */
export const dayNumber = (day: string) => Number(day.slice(8, 10));

/** 'Friday, 12 December' */
export const dayTitle = (day: string) =>
  capitalize(fmt(currentLocale(), { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(dayToUtc(day)));

/** «понедельник» → «Понедельник» (в ru Intl пишет со строчной) */
const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(currentLocale()) + s.slice(1);

/** 'December' */
export const monthName = (day: string) =>
  fmt(currentLocale(), { timeZone: 'UTC', month: 'long' }).format(dayToUtc(day));

/** '19:00' */
export const timeOf = (iso: string, tz: string) =>
  fmt('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

export const endTimeOf = (iso: string, durationMin: number, tz: string) =>
  timeOf(new Date(new Date(iso).getTime() + durationMin * 60_000).toISOString(), tz);

/** 'Today' / 'Tomorrow' / 'Fri 12 Dec' */
export function relativeDay(iso: string, tz: string): string {
  const key = dayKey(iso, tz);
  const today = todayKey(tz);
  if (key === today) return translate(common, 'today');
  if (key === addDays(today, 1)) return translate(common, 'tomorrow');
  return fmt(currentLocale(), { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso)).replace(',', '');
}

/** Для <input type="datetime-local">-подобных полей: момент → 'YYYY-MM-DDTHH:mm' в поясе студии */
export function toLocalInput(iso: string, tz: string): { date: string; time: string } {
  const parts = fmt('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

/** «Свободно мест» на языке интерфейса */
export const seatsLeftLabel = (left: number) =>
  left <= 0 ? translate(common, 'fullyBooked') : left === 1 ? translate(common, 'lastSpot') : translate(common, 'spotsLeft', { n: left });

