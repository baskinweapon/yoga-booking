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

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string) {
  let f = partsFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsFormatters.set(tz, f);
  }
  return f;
}

/** Смещение пояса относительно UTC в момент `instant`, мс. */
function tzOffsetMs(instant: number, tz: string): number {
  const parts = partsFormatter(tz).formatToParts(new Date(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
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
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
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

/** 0 = воскресенье … 6 = суббота */
export function weekday(localDate: string): number {
  const m = DATE_RE.exec(localDate);
  if (!m) throw new Error(`Bad local date: ${localDate}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
}

/** «пт, 12 декабря, 19:00» */
export function formatHuman(date: Date, tz: string): string {
  const day = new Intl.DateTimeFormat('ru-RU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'long' }).format(date);
  const time = new Intl.DateTimeFormat('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(date);
  return `${day}, ${time}`;
}
