/**
 * Удобства бота в личке и в любых чатах:
 *  - /my с кнопками «В календарь» и «Не смогу» у каждой записи (отмена с подтверждением);
 *  - inline-режим: @Bot в любом чате → карточки ближайших занятий с кнопкой записи;
 *  - быстрые ответы на частые вопросы под ответом на обычное сообщение (где, цены, связь).
 */
import { InlineKeyboard, type Bot, type Context } from 'grammy';
import type { InlineQueryResultArticle } from 'grammy/types';
import { and, asc, eq, gte, lt } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { classes, locations, styles, teachers, type Lang } from '../db/schema.js';
import { DATE_LOCALES, t } from '../i18n/index.js';
import { listMyBookings } from '../services/bookings.js';
import { mapsHref } from '../services/locations.js';
import { bookedCountSql } from '../services/mappers.js';
import { handleReminderAction } from '../services/reminderActions.js';
import { fillWaitlistAndNotify, type Log } from '../routes/common.js';
import { miniAppLink } from './instance.js';
import { classBlock, escapeHtml, loadClassInfo, notifyTeacherBooking, notifyTeacherFeedback } from './notify.js';
import { FEEDBACK_CALLBACK_RE, handleFeedbackTap, takeComment } from '../services/feedback.js';
import type { FeedbackMood } from '../db/schema.js';

/* ------------------------------------------------------------------ */
/* /my                                                                 */
/* ------------------------------------------------------------------ */

export const MY_CALLBACK_RE = /^my:(c|y|k):(\d+)$/;
const MAX_MY = 10;
/** Строк с кнопками — не больше, чем удобно листать на телефоне */
const MAX_MY_BUTTONS = 6;

export const icsUrl = (classId: number) => `${config.publicUrl}/api/calendar/class/${classId}.ics`;

/** «Mon 22 · 18:00» на языке пользователя — подпись кнопки календаря */
export function shortWhen(startsAt: Date, lang: Lang): string {
  const d = new Intl.DateTimeFormat(DATE_LOCALES[lang], { weekday: 'short', day: 'numeric', timeZone: config.STUDIO_TZ }).format(startsAt);
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: config.STUDIO_TZ }).format(startsAt);
  return `${d} · ${time}`;
}

/** Текст и кнопки /my. askFor — id записи, для которой показать «Да, освободить / Оставить». */
export function myBookingsView(userId: number, lang: Lang, askFor?: number): { html: string; keyboard: InlineKeyboard } | null {
  const m = t(lang);
  const items = listMyBookings(userId);
  if (items.length === 0) return null;
  const shown = items.slice(0, MAX_MY);
  const blocks = shown.map((b, i) => {
    const block = classBlock(
      {
        name: b.class.title ?? b.class.style.name,
        teacher: b.class.teacher.name,
        startsAt: new Date(b.class.startsAt),
        durationMin: b.class.durationMin,
        location: b.class.location,
        address: b.class.place?.address ?? null,
        mapsUrl: b.class.place ? (b.class.place.mapsUrl ?? mapsHref(b.class.place)) : null,
        languages: b.class.languages,
      },
      lang,
    );
    const mark = i < MAX_MY_BUTTONS ? `<b>${i + 1}.</b> ` : '';
    return mark + block + (b.class.status === 'cancelled' ? `\n🍂 <i>${m.bot.cancelledByStudio}</i>` : '');
  });
  const more = items.length > MAX_MY ? `\n\n<i>${m.bot.myMore(items.length - MAX_MY)}</i>` : '';

  const kb = new InlineKeyboard();
  shown.slice(0, MAX_MY_BUTTONS).forEach((b, i) => {
    if (b.class.status !== 'scheduled') return;
    if (askFor === b.id) {
      kb.text(`${i + 1}. ${m.buttons.yesRelease}`, `my:y:${b.id}`).text(m.buttons.keepSpot, `my:k:${b.id}`).row();
      return;
    }
    kb.url(`📅 ${i + 1}. ${shortWhen(new Date(b.class.startsAt), lang)}`, icsUrl(b.class.id))
      .text(`✖️ ${m.buttons.cantMakeIt}`, `my:c:${b.id}`)
      .row();
  });
  kb.webApp(m.buttons.manageBookings, config.WEBAPP_URL);
  shareRow(kb, lang);
  return { html: `<b>${m.bot.myTitle}</b>\n\n${blocks.join('\n\n')}${more}`, keyboard: kb };
}

/* ------------------------------------------------------------------ */
/* Inline-режим                                                        */
/* ------------------------------------------------------------------ */

/** Ближайшие занятия для inline-выдачи; query — поиск по названию, стилю, учителю, месту. */
export function inlineClassResults(query: string, lang: Lang, now = Date.now()): InlineQueryResultArticle[] {
  const m = t(lang);
  const q = query.trim().toLowerCase();
  const rows = db
    .select({ c: classes, s: styles, t: teachers, l: locations, booked: bookedCountSql })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .leftJoin(locations, eq(classes.locationId, locations.id))
    .where(and(eq(classes.status, 'scheduled'), gte(classes.startsAt, new Date(now)), lt(classes.startsAt, new Date(now + 21 * 86_400_000))))
    .orderBy(asc(classes.startsAt))
    .limit(60)
    .all();

  const results: InlineQueryResultArticle[] = [];
  for (const r of rows) {
    const name = r.c.title ?? r.s.name;
    const place = r.l?.name ?? r.c.location ?? '';
    if (q && ![name, r.s.name, r.t.name, place].some((s) => s.toLowerCase().includes(q))) continue;
    const info = loadClassInfo(r.c.id);
    if (!info) continue;
    const free = r.c.capacity - r.booked;
    const spots = `🌿 ${m.bot.inlineSpots(free)}`;
    results.push({
      type: 'article',
      id: `class-${r.c.id}`,
      title: `${shortWhen(r.c.startsAt, lang)} · ${name}`,
      description: [r.t.name, place, m.bot.inlineSpots(free)].filter(Boolean).join(' · '),
      input_message_content: {
        message_text: `🧘 <b>${m.bot.inlineInvite}</b>\n\n${classBlock(info, lang)}\n${spots}`,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      },
      // В чужих чатах web_app-кнопки нельзя — обычная ссылка t.me/…?startapp открывает Mini App
      reply_markup: new InlineKeyboard().url(m.buttons.bookThisClass, miniAppLink(`class_${r.c.id}`)),
    });
    if (results.length >= 20) break;
  }
  return results;
}

/* ------------------------------------------------------------------ */
/* Частые вопросы                                                      */
/* ------------------------------------------------------------------ */

export const FAQ_CALLBACK_RE = /^faq:(where|prices|contact)$/;

export function faqKeyboard(lang: Lang): InlineKeyboard {
  const b = t(lang).buttons;
  return new InlineKeyboard()
    .webApp(b.openSchedule, config.WEBAPP_URL)
    .row()
    .text(b.faqWhere, 'faq:where')
    .text(b.faqPrices, 'faq:prices')
    .row()
    .text(b.faqContact, 'faq:contact');
}

export function faqWhereHtml(lang: Lang): string {
  const m = t(lang);
  const rows = db.select().from(locations).where(eq(locations.isActive, true)).orderBy(asc(locations.name)).all();
  if (!rows.length) return `${m.bot.faqWhereTitle}\n\n${m.bot.faqWhereEmpty}`;
  const items = rows.map((l) => {
    const head = `${l.outdoor ? '🌊' : '🏠'} <a href="${escapeHtml(mapsHref(l))}"><b>${escapeHtml(l.name)}</b></a>`;
    const addr = l.address ? `\n${escapeHtml(l.address)}` : '';
    const notes = l.notes ? `\n<i>${escapeHtml(l.notes)}</i>` : '';
    return head + addr + notes;
  });
  return `${m.bot.faqWhereTitle}\n\n${items.join('\n\n')}`;
}

export function faqPricesHtml(lang: Lang, now = Date.now()): string {
  const rows = db
    .select({ price: classes.price, kind: classes.kind })
    .from(classes)
    .where(and(eq(classes.status, 'scheduled'), gte(classes.startsAt, new Date(now)), lt(classes.startsAt, new Date(now + 60 * 86_400_000))))
    .all();
  const paid = (k: 'class' | 'event') =>
    rows.filter((r) => (k === 'class' ? r.kind === 'class' : r.kind !== 'class') && r.price != null && r.price > 0).map((r) => r.price!);
  const cls = paid('class');
  const ev = paid('event');
  return t(lang).bot.faqPrices({
    classMin: cls.length ? Math.min(...cls) : null,
    classMax: cls.length ? Math.max(...cls) : null,
    eventMin: ev.length ? Math.min(...ev) : null,
    free: rows.some((r) => r.price === 0),
  });
}

/* ------------------------------------------------------------------ */
/* Регистрация                                                          */
/* ------------------------------------------------------------------ */

export function registerExtras(bot: Bot, ctxLang: (ctx: Context) => Lang, log: Log): void {
  const quiet = (p: Promise<unknown>) => p.catch(() => undefined);

  bot.callbackQuery(MY_CALLBACK_RE, async (ctx) => {
    const [, action, idStr] = ctx.match as RegExpMatchArray;
    const bookingId = Number(idStr);
    const lang = ctxLang(ctx);
    const m = t(lang);
    const toast = (code: Parameters<typeof m.reminder.toast>[0]) => m.reminder.toast(code, config.CANCEL_DEADLINE_MINUTES);
    const redraw = async (askFor?: number) => {
      const view = myBookingsView(ctx.from.id, lang, askFor);
      if (!view) {
        await quiet(ctx.editMessageText(m.bot.myEmpty, { reply_markup: new InlineKeyboard().webApp(m.buttons.findAClass, config.WEBAPP_URL) }));
        return;
      }
      await quiet(
        ctx.editMessageText(view.html, { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: view.keyboard }),
      );
    };

    if (action === 'k') {
      await redraw();
      await ctx.answerCallbackQuery({ text: toast('kept') });
      return;
    }
    // c — спросить; y — освободить. Проверки (чья запись, дедлайн, началось ли) — как у кнопок напоминания.
    const r = handleReminderAction(action === 'c' ? 'no' : 'yes', bookingId, ctx.from.id);
    switch (r.kind) {
      case 'not-yours':
        await ctx.answerCallbackQuery({ text: m.reminder.notYours });
        return;
      case 'gone':
        await redraw();
        await ctx.answerCallbackQuery({ text: toast(r.toast), show_alert: true });
        return;
      case 'ask-release':
        await redraw(bookingId);
        await ctx.answerCallbackQuery({
          text: r.late ? m.reminder.askReleaseLate(config.LATE_CANCEL_MINUTES) : m.reminder.askRelease,
          show_alert: r.late,
        });
        return;
      case 'released':
        fillWaitlistAndNotify(r.classId, log);
        void notifyTeacherBooking(r.classId, ctx.from.id, 'cancelled').catch((err) => log.error({ err }, 'teacher notify failed'));
        await redraw();
        await ctx.answerCallbackQuery({ text: m.reminder.releasedToast });
        return;
      case 'buttons':
        await redraw();
        await ctx.answerCallbackQuery();
        return;
    }
  });

  /* ---------------- отзыв после занятия ---------------- */

  bot.callbackQuery(FEEDBACK_CALLBACK_RE, async (ctx) => {
    const [, action, idStr] = ctx.match as RegExpMatchArray;
    const lang = ctxLang(ctx);
    const m = t(lang);
    const r = handleFeedbackTap(action as FeedbackMood | 'off', Number(idStr), ctx.from.id, ctx.callbackQuery.message?.message_id);
    switch (r.kind) {
      case 'not-yours':
        await ctx.answerCallbackQuery({ text: m.reminder.notYours });
        return;
      case 'gone':
        await quiet(ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }));
        await ctx.answerCallbackQuery({ text: m.feedback.gone });
        return;
      case 'opted-out':
        await quiet(ctx.editMessageText(m.feedback.optedOut, { reply_markup: new InlineKeyboard() }));
        await ctx.answerCallbackQuery();
        return;
      case 'saved': {
        const teacher = escapeHtml(loadClassInfo(r.classId)?.teacher ?? '');
        const html = r.mood === 'bad' ? m.feedback.thanksBad(teacher) : m.feedback.thanks(teacher);
        // кнопка отказа остаётся — её можно нажать и после ответа
        await quiet(
          ctx.editMessageText(html, {
            parse_mode: 'HTML',
            reply_markup: new InlineKeyboard().text(m.feedback.optOut, `fb:off:${idStr}`),
          }),
        );
        await ctx.answerCallbackQuery({ text: m.feedback.toast });
        return;
      }
    }
  });

  bot.on('inline_query', async (ctx) => {
    const lang = ctxLang(ctx);
    const results = inlineClassResults(ctx.inlineQuery.query, lang);
    await ctx.answerInlineQuery(results, {
      cache_time: 60,
      is_personal: false,
      ...(results.length ? {} : { button: { text: t(lang).bot.inlineEmpty, start_parameter: 'schedule' } }),
    });
  });

  bot.callbackQuery(FAQ_CALLBACK_RE, async (ctx) => {
    const [, what] = ctx.match as RegExpMatchArray;
    const lang = ctxLang(ctx);
    const m = t(lang);
    const html =
      what === 'where' ? faqWhereHtml(lang) : what === 'prices' ? faqPricesHtml(lang) : m.bot.faqContact(!!config.GROUP_URL);
    const kb = new InlineKeyboard().webApp(m.buttons.openSchedule, config.WEBAPP_URL);
    if (what === 'contact' && config.GROUP_URL) kb.row().url(m.buttons.groupChat, config.GROUP_URL);
    await ctx.reply(html, { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: kb });
    await ctx.answerCallbackQuery();
  });
}

/** Кнопка «Поделиться занятием» — только если в BotFather включён inline-режим */
let inlineEnabled = false;
export const setInlineEnabled = (v: boolean) => {
  inlineEnabled = v;
};
export const shareRow = (kb: InlineKeyboard, lang: Lang): InlineKeyboard =>
  inlineEnabled ? kb.row().switchInline(`📤 ${t(lang).bot.inlineSwitch}`, '') : kb;


/** Текст в личке — комментарий к отзыву? Тогда сохранить, сказать спасибо и передать преподавателю. */
export async function tryFeedbackComment(ctx: Context, lang: Lang, log: Log): Promise<boolean> {
  const text = ctx.message?.text;
  if (!ctx.from || !text || text.startsWith('/')) return false;
  const r = takeComment(ctx.from.id, text, ctx.message?.reply_to_message?.message_id);
  if (!r) return false;
  const teacher = escapeHtml(loadClassInfo(r.classId)?.teacher ?? '');
  await ctx.reply(t(lang).feedback.commentSaved(teacher));
  void notifyTeacherFeedback(r.classId, ctx.from.id, r.mood, r.comment).catch((err) => log.error({ err }, 'teacher feedback notify failed'));
  return true;
}
