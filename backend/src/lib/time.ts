/**
 * Работа с часовым поясом студии без внешних библиотек.
 * В БД всё в UTC; «локальные» строки — стеновое время студии.
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function isLocalDate(s: string): boolean {
  return DATE_RE.test(s);
}

export function isLocalDateTime(s: string): boolean {
  return DATETIME_RE.test(s);
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(locale: string, opts: Intl.DateTimeFormatOptions) {
  const key = locale + JSON.stringify(opts);
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, opts);
    formatters.set(key, f);
  }
  return f;
}

/** Смещение пояса относительно UTC в момент `instant`, мс. */
function tzOffsetMs(instant: number, tz: string): number {
  const parts = fmt('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** 'YYYY-MM-DDTHH:mm' (время студии) → UTC Date. */
export function zonedToUtc(local: string, tz: string): Date {
  const m = DATETIME_RE.exec(local);
  if (!m) throw new Error(`Bad local datetime: ${local}`);
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off1 = tzOffsetMs(guess, tz);
  let result = guess - off1;
  const off2 = tzOffsetMs(result, tz);
  if (off2 !== off1) result = guess - off2;
  return new Date(result);
}

/** UTC Date → 'YYYY-MM-DD' в поясе студии. */
export function utcToLocalDate(date: Date, tz: string): string {
  return fmt('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function todayLocal(tz: string, now = new Date()): string {
  return utcToLocalDate(now, tz);
}

export function addDays(localDate: string, days: number): string {
  const m = DATE_RE.exec(localDate);
  if (!m) throw new Error(`Bad local date: ${localDate}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(localDate: string): number {
  const m = DATE_RE.exec(localDate);
  if (!m) throw new Error(`Bad local date: ${localDate}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
}

/** '19:00' */
export function formatTime(date: Date, tz: string): string {
  return fmt('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}

/**
 * 'Fri 12 Dec · 19:00' (en-GB) · 'Пт, 12 дек. · 19:00' (ru-RU) · 'יום ו׳, 12 בדצמ׳ · 19:00' (he-IL).
 * Время — всегда в поясе студии `tz`.
 */
export function formatHuman(date: Date, tz: string, locale: 'en-GB' | 'ru-RU' | 'he-IL' = 'en-GB'): string {
  let day = fmt(locale, { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(date);
  if (locale === 'en-GB') day = day.replace(',', '');
  else if (locale === 'ru-RU') day = day.charAt(0).toUpperCase() + day.slice(1);
  return `${day} · ${formatTime(date, tz)}`;
}

/** 'YYYY-MM-DD' → 'Sunday · 14 Dec' */
export function formatDayHeading(localDate: string): string {
  const m = DATE_RE.exec(localDate);
  if (!m) throw new Error(`Bad local date: ${localDate}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const wd = fmt('en-GB', { timeZone: 'UTC', weekday: 'long' }).format(d);
  const dm = fmt('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(d);
  return `${wd} · ${dm}`;
}
