/**
 * Анонс расписания на неделю — через ANNOUNCE_DELAY_MIN минут после Хавдалы (исход Шаббата).
 *
 * Как работает:
 *  - Время Хавдалы считает @hebcal/core для SHABBAT_CITY (по умолчанию Tel Aviv, tzeit 8.5°).
 *    Если сразу за Шаббатом идёт праздник (Йом-Тов), берётся Хавдала по его окончании.
 *  - Проверка раз в минуту: дёшево, точность до минуты, и после рестарта процесса
 *    анонс всё равно уйдёт (в пределах GRACE_MS после расчётного времени).
 *  - Таблица scheduled_posts гарантирует, что анонс недели уходит один раз.
 *  - Неделя анонса — воскресенье…пятница, которые идут сразу после этого Шаббата.
 */
import { HebrewCalendar, Location } from '@hebcal/core';
import { and, asc, eq, gte, inArray, lt } from 'drizzle-orm';
import { schedule, type ScheduledTask } from 'node-cron';
import { bookButton, GroupNotConfiguredError, isGroupConfigured, MESSAGE_LIMIT, plainLength, postText } from '../bot/group.js';
import { escapeHtml, placeLine } from '../bot/notify.js';
import { langTag } from '../i18n/index.js';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { classes, locations, scheduledPosts, styles, teachers } from '../db/schema.js';
import { addDays, formatDayHeading, formatTime, todayLocal, utcToLocalDate, weekday, zonedToUtc } from '../lib/time.js';
import { mapsHref } from './locations.js';
import { classWeather } from './weather.js';
import { weatherEmoji } from '../i18n/weatherEmoji.js';
import { miniAppLink } from '../bot/instance.js';
import type { ClassWeatherDto } from '@yoga/shared';
import { bookedCountSql } from './mappers.js';

/** Сколько можно опоздать с анонсом (например, сервер перезагружался), прежде чем пропустить неделю. */
const GRACE_MS = 12 * 60 * 60_000;
/** Пауза между повторами при ошибке отправки. */
const RETRY_MS = 10 * 60_000;

type Log = { info: (m: string) => void; warn: (o: object | string, m?: string) => void; error: (o: object, m: string) => void };

/* ------------------------------------------------------------------ */
/* Хавдала                                                             */
/* ------------------------------------------------------------------ */

function studioLocation(): Location {
  return (
    Location.lookup(config.SHABBAT_CITY) ??
    new Location(32.08088, 34.78057, true, 'Asia/Jerusalem', 'Tel Aviv', 'IL')
  );
}

const havdalahCache = new Map<string, Date>();

/**
 * Момент Хавдалы, завершающей Шаббат `saturday` ('YYYY-MM-DD').
 * Ищем первое событие Havdalah с субботы по вторник — так учитывается Йом-Тов сразу после Шаббата.
 */
export function havdalahFor(saturday: string): Date {
  const cached = havdalahCache.get(saturday);
  if (cached) return cached;

  const [y, m, d] = saturday.split('-').map(Number) as [number, number, number];
  const start = new Date(y, m - 1, d);
  const end = new Date(y, m - 1, d + 3);
  const events = HebrewCalendar.calendar({ start, end, location: studioLocation(), candlelighting: true });
  const havdalah = events
    .filter((e) => e.getDesc() === 'Havdalah')
    .map((e) => (e as unknown as { eventTime?: Date }).eventTime)
    .find((t): t is Date => t instanceof Date);

  if (!havdalah) throw new Error(`Hebcal: no Havdalah found for ${saturday}`);
  havdalahCache.set(saturday, havdalah);
  if (havdalahCache.size > 20) havdalahCache.delete(havdalahCache.keys().next().value!);
  return havdalah;
}

export interface AnnouncementSlot {
  /** Шаббат (суббота), после которого публикуем */
  saturday: string;
  /** Воскресенье недели анонса — ключ публикации */
  weekStart: string;
  havdalah: Date;
  postAt: Date;
}

export function slotForSaturday(saturday: string): AnnouncementSlot {
  const havdalah = havdalahFor(saturday);
  return {
    saturday,
    weekStart: addDays(saturday, 1),
    havdalah,
    postAt: new Date(havdalah.getTime() + config.ANNOUNCE_DELAY_MIN * 60_000),
  };
}

/** Слот последнего Шаббата (сегодня, если сегодня суббота). */
export function currentSlot(now = new Date()): AnnouncementSlot {
  const today = todayLocal(config.STUDIO_TZ, now);
  return slotForSaturday(addDays(today, -((weekday(today) + 1) % 7)));
}

/** Ближайший слот в будущем — для логов и /preview_announcement. */
export function nextSlot(now = new Date()): AnnouncementSlot {
  const cur = currentSlot(now);
  return cur.postAt.getTime() > now.getTime() ? cur : slotForSaturday(addDays(cur.saturday, 7));
}

/** Неделя для анонса «на предстоящую неделю» в произвольный момент (для превью). */
export function upcomingWeekStart(now = new Date()): string {
  const today = todayLocal(config.STUDIO_TZ, now);
  const wd = weekday(today);
  return wd === 0 ? today : addDays(today, 7 - wd);
}

/* ------------------------------------------------------------------ */
/* Текст анонса                                                        */
/* ------------------------------------------------------------------ */

function spotsLabel(free: number): string {
  if (free <= 0) return '<i>fully booked · waitlist open</i>';
  if (free === 1) return '<b>🔥 last spot!</b>';
  if (free <= 3) return `<b>🔥 ${free} spots left</b>`;
  return `${free} spots`;
}

function shortDate(localDate: string): string {
  const [y, m, d] = localDate.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

const KIND_LABEL: Record<string, string> = { workshop: '✨ Workshop', retreat: '🏕 Retreat', special: '🌙 Special' };

/** «☀️ 22° · 🌅 16:45», при плохом прогнозе — «⚠️ 🌧️ 17° · rain 70% · wind 38 km/h» */
function weatherShort(w: ClassWeatherDto | null): string | null {
  if (!w) return null;
  const parts = [`${weatherEmoji(w.code)} ${w.tempC}°`];
  if (w.rainPct >= 30) parts.push(`rain ${w.rainPct}%`);
  if (w.windKmh >= 25) parts.push(`wind ${w.windKmh} km/h`);
  if (w.sunset) parts.push(`🌅 ${w.sunset}`);
  return (w.bad ? '⚠️ ' : '') + parts.join(' · ');
}

function priceLabel(price: number | null): string | null {
  if (price === 0) return '🎁 <b>Free</b>';
  return price != null ? `💳 ₪${price}` : null;
}

export interface WeeklyAnnouncement {
  html: string;
  classCount: number;
}

/**
 * Анонс на воскресенье…пятницу, начиная с `weekStart`.
 * Каждый день — заголовок и цитата-блок с занятиями (Telegram рисует её с полосой слева):
 *   <b>08:00 · Hatha</b> — Noa Levi · 60 min
 *   📍 Gordon Beach (ссылка на карту) · ☀️ 22° · 🌅 16:45
 *   💳 ₪60 · 🗣 RU · 6 spots · Book → (открывает занятие в Mini App)
 * Таблиц в Telegram нет, моноширинная «таблица» на телефоне ломается — поэтому карточки.
 */
export function buildWeeklyAnnouncement(
  weekStart: string,
  now = Date.now(),
  /** При обновлении уже опубликованного поста отменённые занятия остаются, но зачёркнутыми */
  opts: { showCancelled?: boolean } = {},
): WeeklyAnnouncement {
  const from = zonedToUtc(`${weekStart}T00:00`, config.STUDIO_TZ);
  const to = zonedToUtc(`${addDays(weekStart, 6)}T00:00`, config.STUDIO_TZ); // до субботы

  const rows = db
    .select({ c: classes, s: styles, t: teachers, l: locations, booked: bookedCountSql })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .leftJoin(locations, eq(classes.locationId, locations.id))
    .where(
      and(
        opts.showCancelled ? inArray(classes.status, ['scheduled', 'cancelled']) : eq(classes.status, 'scheduled'),
        gte(classes.startsAt, from),
        lt(classes.startsAt, to),
      ),
    )
    .orderBy(asc(classes.startsAt))
    .all();

  const byDay = new Map<string, string[]>();
  let outdoor = 0;
  const prices: number[] = [];
  let scheduled = 0;
  for (const r of rows) {
    const day = utcToLocalDate(r.c.startsAt, config.STUDIO_TZ);
    if (r.c.status === 'cancelled') {
      const label = r.c.title ? escapeHtml(r.c.title) : escapeHtml(r.s.name);
      byDay.set(day, [...(byDay.get(day) ?? []), `<s>${formatTime(r.c.startsAt, config.STUDIO_TZ)} · ${label} — ${escapeHtml(r.t.name)}</s>\n❌ <i>Cancelled</i>`]);
      continue;
    }
    scheduled++;
    const kind = KIND_LABEL[r.c.kind];
    const name = r.c.title ? `${escapeHtml(r.c.title)} <i>(${escapeHtml(r.s.name)})</i>` : escapeHtml(r.s.name);
    const head =
      (kind ? `<i>${kind}</i>\n` : '') +
      `<b>${formatTime(r.c.startsAt, config.STUDIO_TZ)} · ${name}</b> — ${escapeHtml(r.t.name)} · ${r.c.durationMin} min`;
    const weather = classWeather(r.l, r.c.startsAt, r.c.durationMin, now);
    if (r.l?.outdoor) outdoor++;
    const place = [placeLine({ location: r.l?.name ?? r.c.location, mapsUrl: r.l ? mapsHref(r.l) : null }), weatherShort(weather)]
      .filter(Boolean)
      .join(' · ');
    if (r.c.price != null && r.c.price > 0) prices.push(r.c.price);
    const book = `<a href="${escapeHtml(miniAppLink(`class_${r.c.id}`))}">Book →</a>`;
    const tail = [priceLabel(r.c.price), langTag(r.c.languages), spotsLabel(r.c.capacity - r.booked), book].filter(Boolean).join(' · ');
    byDay.set(day, [...(byDay.get(day) ?? []), [head, place, tail].filter(Boolean).join('\n')]);
  }

  const range = `${shortDate(weekStart)} – ${shortDate(addDays(weekStart, 5))}`;
  const intro =
    `🌿 <b>Shavua tov from ${escapeHtml(config.STUDIO_NAME)}</b>\n` +
    `<i>Your week on the mat · ${range}</i>`;

  if (scheduled === 0 && rows.length === 0) {
    return {
      html: `${intro}\n\nThe new schedule is being prepared with love — check back very soon 🤍`,
      classCount: 0,
    };
  }

  // Неделя одной строкой: сколько занятий, сколько на улице, цена «от»
  const summary = [
    `<b>${scheduled} ${scheduled === 1 ? 'class' : 'classes'}</b>`,
    outdoor ? `🌊 ${outdoor} outdoors` : null,
    prices.length ? `from ₪${Math.min(...prices)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const outro = `Tap <b>Book →</b> next to a class, or open the full schedule 👇`;
  let body = '';
  for (const [day, items] of byDay) {
    const block = `\n\n🗓 <b>${formatDayHeading(day)}</b>\n<blockquote>${items.join('\n\n')}</blockquote>`;
    // Сообщение Telegram — максимум 4096 символов; длинную неделю аккуратно обрезаем.
    if (plainLength(intro + summary + body + block + outro) + 60 > MESSAGE_LIMIT) {
      body += '\n\n<i>…and more classes in the app.</i>';
      break;
    }
    body += block;
  }

  return { html: `${intro}\n${summary}${body}\n\n${outro}`, classCount: scheduled };
}

/* ------------------------------------------------------------------ */
/* Публикация                                                          */
/* ------------------------------------------------------------------ */

const postKey = (weekStart: string) => `weekly-announcement:${weekStart}`;

/** URL обложки анонса: WEEKLY_COVER_URL, иначе brand/weekly-cover.png рядом с Mini App (GitHub Pages). */
export function weeklyCoverUrl(): string | undefined {
  if (config.WEEKLY_COVER_URL !== undefined) return config.WEEKLY_COVER_URL || undefined;
  return new URL('brand/weekly-cover.png', config.WEBAPP_URL).toString();
}

export async function publishWeeklyAnnouncement(
  weekStart: string,
  override?: { chatId: number; threadId?: number },
): Promise<{ messageId: number; classCount: number }> {
  const { html, classCount } = buildWeeklyAnnouncement(weekStart);
  const messageId = await postText('announcements', html, bookButton('Book a Class ✨', 'schedule'), override, weeklyCoverUrl());
  return { messageId, classCount };
}

let lastFailureAt = 0;

/** Один проход планировщика. Экспортирован для тестов. */
export async function runAnnouncementCheck(log: Log, now = new Date()): Promise<'sent' | 'skipped' | 'idle'> {
  if (!config.ANNOUNCEMENTS_ENABLED || !isGroupConfigured('announcements')) return 'idle';

  const slot = currentSlot(now);
  const t = now.getTime();
  if (t < slot.postAt.getTime() || t > slot.postAt.getTime() + GRACE_MS) return 'idle';

  const key = postKey(slot.weekStart);
  if (db.select().from(scheduledPosts).where(eq(scheduledPosts.key, key)).get()) return 'idle';
  if (t - lastFailureAt < RETRY_MS) return 'idle';

  const { classCount } = buildWeeklyAnnouncement(slot.weekStart);
  if (classCount === 0) {
    // Пустое расписание не публикуем, но отмечаем неделю — чтобы не проверять каждую минуту.
    db.insert(scheduledPosts).values({ key, sentAt: now, messageId: null }).onConflictDoNothing().run();
    log.warn(`Weekly announcement for ${slot.weekStart} skipped: no classes scheduled`);
    return 'skipped';
  }

  try {
    const { messageId } = await publishWeeklyAnnouncement(slot.weekStart);
    db.insert(scheduledPosts).values({ key, sentAt: new Date(), messageId }).onConflictDoNothing().run();
    log.info(`Weekly announcement for ${slot.weekStart} posted (${classCount} classes)`);
    return 'sent';
  } catch (err) {
    lastFailureAt = t;
    if (err instanceof GroupNotConfiguredError) return 'idle';
    log.error({ err }, 'weekly announcement failed, will retry');
    return 'idle';
  }
}

export function startShabbatScheduler(log: Log): ScheduledTask | null {
  if (!config.ANNOUNCEMENTS_ENABLED) {
    log.info('Weekly announcements disabled (ANNOUNCEMENTS_ENABLED=false)');
    return null;
  }
  if (!isGroupConfigured('announcements')) {
    log.warn('Weekly announcements: GROUP_CHAT_ID not set — scheduler idle');
  } else {
    const next = nextSlot();
    log.info(
      `Next weekly announcement: ${next.postAt.toISOString()} ` +
        `(Havdalah ${next.havdalah.toISOString()} + ${config.ANNOUNCE_DELAY_MIN} min, ${config.SHABBAT_CITY})`,
    );
  }

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runAnnouncementCheck(log);
    } catch (err) {
      log.error({ err }, 'announcement check failed');
    } finally {
      running = false;
    }
  };
  const task = schedule('* * * * *', tick);
  void tick();
  return task;
}
