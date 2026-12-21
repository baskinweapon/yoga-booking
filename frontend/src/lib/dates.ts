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

/**
 * «07:30–09:30» в изоляции слева-направо: в иврите (RTL) без неё время переворачивается в «09:30–07:30».
 */
export const timeRange = (iso: string, durationMin: number, tz: string) =>
  `\u2066${timeOf(iso, tz)}–${endTimeOf(iso, durationMin, tz)}\u2069`;

/** «Свободно мест» на языке интерфейса */
export const seatsLeftLabel = (left: number) =>
  left <= 0 ? translate(common, 'fullyBooked') : left === 1 ? translate(common, 'lastSpot') : translate(common, 'spotsLeft', { n: left });


/**
 * Когда проходит мероприятие: в один день — «Fri 26 Dec · 18:00–20:30»,
 * несколько дней — «26–28 Dec» (через Intl.formatRange, на языке интерфейса).
 */
export function eventWhen(iso: string, durationMin: number, tz: string): string {
  const start = new Date(iso);
  const end = new Date(start.getTime() + durationMin * 60_000 - 1);
  if (dayKey(start, tz) === dayKey(end, tz)) {
    return `${relativeDay(iso, tz)} · ${timeRange(iso, durationMin, tz)}`;
  }
  const f = fmt(currentLocale(), { timeZone: tz, day: 'numeric', month: 'short' });
  return `${f.formatRange(start, end)} · ${timeOf(iso, tz)}`;
}

/** Мероприятие на несколько дней: сколько календарных дней оно занимает (1 — один день). */
export function eventDays(iso: string, durationMin: number, tz: string): number {
  const a = dayKey(iso, tz);
  const b = dayKey(new Date(new Date(iso).getTime() + durationMin * 60_000 - 1), tz);
  return Math.round((dayToUtc(b).getTime() - dayToUtc(a).getTime()) / 86_400_000) + 1;
}

/** Длительность коротко: «75 мин» / «2 ч 30 мин» / «2 дн.» — через Intl на языке интерфейса. */
export function durationShort(min: number): string {
  const u = (n: number, unit: 'day' | 'hour' | 'minute') =>
    fmtUnit(unit).format(n);
  if (min < 120) return u(min, 'minute');
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d) return [u(d, 'day'), h && u(h, 'hour')].filter(Boolean).join(' ');
  return [u(h, 'hour'), m && u(m, 'minute')].filter(Boolean).join(' ');
}

const unitCache = new Map<string, Intl.NumberFormat>();
function fmtUnit(unit: 'day' | 'hour' | 'minute') {
  const key = currentLocale() + unit;
  let f = unitCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(currentLocale(), { style: 'unit', unit, unitDisplay: 'short' });
    unitCache.set(key, f);
  }
  return f;
}
