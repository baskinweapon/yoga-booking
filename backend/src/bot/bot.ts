import { Bot, InlineKeyboard, type Context } from 'grammy';
import { config } from '../config.js';
import { isAdminId } from '../middleware/auth.js';
import { listMyBookings } from '../services/bookings.js';
import { mapsHref } from '../services/locations.js';
import { nextSlot, publishWeeklyAnnouncement, upcomingWeekStart } from '../services/shabbatScheduler.js';
import { getUser, setCanMessage, upsertTelegramUser, userLang } from '../services/users.js';
import { bookButton, GroupNotConfiguredError, isGroupConfigured } from './group.js';
import { redeemInvite, INVITE_PREFIX, type RedeemResult } from '../services/team.js';
import {
  appTabUrl,
  applicationHtml,
  classBlock,
  escapeHtml,
  loadClassInfo,
  notifyApplicationDecision,
  notifyTeacherWelcome,
  openAppKeyboard,
  reminderKeyboard,
} from './notify.js';
import { APPLICATION_CALLBACK_RE, decideApplication, type DecideResult } from '../services/teacherApplications.js';
import { canManageTeam } from '../services/groupAdmins.js';
import { fillWaitlistAndNotify, type Log } from '../routes/common.js';
import { handleReminderAction, REMINDER_CALLBACK_RE, type ReminderAction } from '../services/reminderActions.js';
import { LANGS, type Lang } from '../db/schema.js';
import { messages, t } from '../i18n/index.js';
import { reportError } from '../lib/alerts.js';

/** Логгер для фоновых задач из обработчиков бота. */
const botLog = {
  info: (obj: unknown, msg?: string) => console.info(msg ?? '', obj),
  error: (obj: unknown, msg?: string) => console.error(msg ?? '', obj),
} as Log;

/** Язык того, кто пишет / нажимает кнопку: из БД (выбор в приложении), иначе language_code Telegram. */
const ctxLang = (ctx: Context): Lang => {
  if (!ctx.from) return 'en';
  return userLang(getUser(ctx.from.id) ?? { uiLang: null, languageCode: ctx.from.language_code ?? null });
};

const isAdmin = (ctx: Context) => !!ctx.from && isAdminId(ctx.from.id);

export function createBot(): Bot {
  const bot = new Bot(config.BOT_TOKEN);

  // Любое сообщение в личке = пользователь разрешил боту писать.
  bot.use(async (ctx, next) => {
    if (ctx.chat?.type === 'private' && ctx.from && !ctx.from.is_bot) {
      upsertTelegramUser(ctx.from);
      setCanMessage(ctx.from.id, true);
    }
    await next();
  });

  /* ---------------- админ-команды (личка и группа) ---------------- */

  /**
   * /preview_announcement        — опубликовать анонс предстоящей недели в топик анонсов прямо сейчас
   * /preview_announcement here   — показать анонс в текущем чате (ничего не публикуя в группу)
   */
  bot.command('preview_announcement', async (ctx) => {
    if (!isAdmin(ctx)) return;
    const here = ctx.match.trim().toLowerCase() === 'here' || !isGroupConfigured('announcements');
    const weekStart = upcomingWeekStart();
    const override = here
      ? { chatId: ctx.chat.id, ...(ctx.msg.message_thread_id ? { threadId: ctx.msg.message_thread_id } : {}) }
      : undefined;

    try {
      const { classCount } = await publishWeeklyAnnouncement(weekStart, override);
      const next = nextSlot();
      const fmt = new Intl.DateTimeFormat('en-GB', {
        timeZone: config.STUDIO_TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
      });
      const where = here ? 'above' : 'to the announcements topic';
      const note = !isGroupConfigured('announcements')
        ? '\n\n⚠️ GROUP_CHAT_ID is not set, so the preview was sent here.'
        : '';
      if (!here || ctx.chat.type === 'private') {
        await ctx.reply(
          `✅ Preview posted ${where} (week of ${weekStart}, ${classCount} classes).\n` +
            `Next automatic post: ${fmt.format(next.postAt)} — ${config.ANNOUNCE_DELAY_MIN} min after Havdalah.${note}`,
        );
      }
    } catch (err) {
      const msg = err instanceof GroupNotConfiguredError ? err.message : 'Could not post the announcement — check the bot logs.';
      console.error('preview_announcement failed', err);
      await ctx.reply(`❌ ${msg}`);
    }
  });

  /* ---------------- кнопки в напоминании о занятии ---------------- */

  bot.callbackQuery(REMINDER_CALLBACK_RE, async (ctx) => {
    const [, action, idStr] = ctx.match as RegExpMatchArray;
    const bookingId = Number(idStr);
    const r = handleReminderAction(action as ReminderAction, bookingId, ctx.from.id);
    // «message is not modified» и подобное — не страшно: кнопка уже в нужном состоянии
    const quiet = (p: Promise<unknown>) => p.catch(() => undefined);
    // Ответы — на языке того, кто нажал
    const lang = ctxLang(ctx);
    const m = t(lang);
    const toast = (code: Parameters<typeof m.reminder.toast>[0]) => m.reminder.toast(code, config.CANCEL_DEADLINE_MINUTES);

    switch (r.kind) {
      case 'not-yours':
        await ctx.answerCallbackQuery({ text: m.reminder.notYours });
        return;
      case 'gone':
        await quiet(ctx.editMessageReplyMarkup({ reply_markup: openAppKeyboard(lang) }));
        await ctx.answerCallbackQuery({ text: toast(r.toast), show_alert: true });
        return;
      case 'buttons':
        await quiet(ctx.editMessageReplyMarkup({ reply_markup: reminderKeyboard(bookingId, { confirmed: r.confirmed }, lang) }));
        await ctx.answerCallbackQuery(r.toast ? { text: toast(r.toast) } : {});
        return;
      case 'ask-release':
        await quiet(ctx.editMessageReplyMarkup({ reply_markup: reminderKeyboard(bookingId, { askRelease: true }, lang) }));
        await ctx.answerCallbackQuery({
          text: r.late ? m.reminder.askReleaseLate(config.LATE_CANCEL_MINUTES) : m.reminder.askRelease,
          show_alert: r.late,
        });
        return;
      case 'released': {
        fillWaitlistAndNotify(r.classId, botLog);
        const info = loadClassInfo(r.classId);
        await quiet(
          ctx.editMessageText(m.reminder.released(info ? classBlock(info, lang) : ''), {
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true },
            reply_markup: openAppKeyboard(lang, m.buttons.findAnotherClass),
          }),
        );
        await ctx.answerCallbackQuery({ text: m.reminder.releasedToast });
        return;
      }
    }
  });

  /* ---------------- заявка «стать учителем»: кнопки в личке админа ---------------- */

  bot.callbackQuery(APPLICATION_CALLBACK_RE, async (ctx) => {
    const [, action, idStr] = ctx.match as RegExpMatchArray;
    const lang = ctxLang(ctx);
    const m = t(lang);
    const quiet = (p: Promise<unknown>) => p.catch(() => undefined);
    if (!(await canManageTeam(ctx.from.id))) {
      await ctx.answerCallbackQuery({ text: m.application.notAllowed, show_alert: true });
      return;
    }
    upsertTelegramUser(ctx.from);
    const approve = action === 'ok';
    let r: DecideResult;
    try {
      r = decideApplication(Number(idStr), approve, ctx.from.id);
    } catch {
      await quiet(ctx.editMessageReplyMarkup({ reply_markup: openAppKeyboard(lang) }));
      await ctx.answerCallbackQuery();
      return;
    }
    const approved = r.application.status === 'approved';
    const who = escapeHtml([ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' '));
    const footer = r.kind === 'decided' ? (approved ? m.application.approvedBy(who) : m.application.rejectedBy(who)) : m.application.already(approved);
    await quiet(
      ctx.editMessageText(`${applicationHtml(r.application, m)}\n\n<b>${footer}</b>`, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: new InlineKeyboard().webApp(m.buttons.openApplications, appTabUrl('studio')),
      }),
    );
    await ctx.answerCallbackQuery(r.kind === 'already' ? { text: m.application.already(approved) } : {});
    if (r.kind === 'decided') void notifyApplicationDecision(r.application.userId, approved).catch((err) => console.error('application reply failed', err));
  });

  /** /whereami — chat id и id топика: нужны для GROUP_CHAT_ID и TOPIC_*_ID в .env. */
  bot.command('whereami', async (ctx) => {
    if (!isAdmin(ctx)) return;
    const thread = ctx.msg.message_thread_id;
    await ctx.reply(
      `<b>Chat:</b> ${escapeHtml(ctx.chat.type === 'private' ? 'private' : (ctx.chat.title ?? ''))}\n` +
        `<b>GROUP_CHAT_ID</b> = <code>${ctx.chat.id}</code>\n` +
        `<b>Topic id</b> = <code>${thread ?? '— (General / no topic)'}</code>`,
      { parse_mode: 'HTML', ...(thread ? { message_thread_id: thread } : {}) },
    );
  });

  /* ---------------- личные сообщения ---------------- */

  const dm = bot.chatType('private');

  dm.command('start', async (ctx) => {
    const payload = ctx.match.trim();
    const studio = escapeHtml(config.STUDIO_NAME);

    // Инвайт преподавателя: t.me/<bot>?start=invite_<token>
    if (payload.startsWith(INVITE_PREFIX)) {
      const user = upsertTelegramUser(ctx.from);
      const result = redeemInvite(payload.slice(INVITE_PREFIX.length), user);
      if (result === 'granted') {
        await notifyTeacherWelcome(user.id);
      } else {
        const lang = userLang(user);
        const m = t(lang);
        const replies: Record<Exclude<RedeemResult, 'granted'>, string> = {
          already: m.bot.inviteAlready(studio),
          invalid: m.bot.inviteInvalid,
          expired: m.bot.inviteExpired,
          used: m.bot.inviteUsed,
        };
        await ctx.reply(replies[result], {
          parse_mode: 'HTML',
          reply_markup: openAppKeyboard(lang, result === 'already' ? m.buttons.openTeacherStudio : m.buttons.openTheApp),
        });
      }
      return;
    }

    const lang = ctxLang(ctx);
    const m = t(lang);
    await ctx.reply(m.bot.welcome(studio), {
      parse_mode: 'HTML',
      reply_markup: openAppKeyboard(lang, m.buttons.openScheduleWelcome),
    });
  });

  dm.command('schedule', async (ctx) => {
    const lang = ctxLang(ctx);
    await ctx.reply(t(lang).bot.schedule, { reply_markup: openAppKeyboard(lang) });
  });

  dm.command('my', async (ctx) => {
    const lang = ctxLang(ctx);
    const m = t(lang);
    const items = listMyBookings(ctx.from.id);
    if (items.length === 0) {
      await ctx.reply(m.bot.myEmpty, { reply_markup: openAppKeyboard(lang, m.buttons.findAClass) });
      return;
    }
    const text = items
      .slice(0, 10)
      .map(
        (b) =>
          classBlock(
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
          ) + (b.class.status === 'cancelled' ? `\n🍂 <i>${m.bot.cancelledByStudio}</i>` : ''),
      )
      .join('\n\n');
    await ctx.reply(`<b>${m.bot.myTitle}</b>\n\n${text}`, {
      parse_mode: 'HTML',
      reply_markup: openAppKeyboard(lang, m.buttons.manageBookings),
    });
  });

  dm.on('message', async (ctx) => {
    const lang = ctxLang(ctx);
    await ctx.reply(t(lang).bot.fallback, { reply_markup: openAppKeyboard(lang) });
  });

  /* ---------------- приветствие новых участников группы ---------------- */

  // Короткое приветствие с кнопкой приложения; через WELCOME_TTL_MS бот его удаляет, чтобы не засорять чат.
  // Имена — обычным текстом, без упоминаний: никого не пингуем.
  bot.on('message:new_chat_members', async (ctx) => {
    if (config.GROUP_CHAT_ID === undefined || ctx.chat.id !== config.GROUP_CHAT_ID) return;
    const people = ctx.msg.new_chat_members.filter((u) => !u.is_bot);
    if (!people.length) return;
    const names = people.map((u) => `<b>${escapeHtml(u.first_name)}</b>`).join(', ');
    const sent = await ctx.reply(welcomeHtml(names, config.STUDIO_NAME), {
      parse_mode: 'HTML',
      reply_markup: bookButton('Open the app 🌿', 'schedule'),
      reply_parameters: { message_id: ctx.msg.message_id, allow_sending_without_reply: true },
      link_preview_options: { is_disabled: true },
    });
    setTimeout(() => {
      void ctx.api.deleteMessage(ctx.chat.id, sent.message_id).catch(() => undefined);
    }, WELCOME_TTL_MS).unref();
  });

  // В группах бот молчит на обычные сообщения.

  bot.catch((err) => {
    console.error('Bot error', err.error);
    reportError('bot', err.error, `update ${err.ctx.update.update_id}`);
  });

  return bot;
}

/**
 * Команды и кнопка меню — выставляются при каждом старте, чтобы не зависеть от ручной настройки.
 * Описания команд — на en (по умолчанию) и отдельно для language_code ru / he.
 * Админ-команды и подпись кнопки меню (у неё нет языковых вариантов в Bot API) — на английском.
 */
const WELCOME_TTL_MS = 10 * 60_000;

/**
 * Профиль бота: description — текст на пустом экране бота до /start («What can this bot do?»),
 * short — строка в профиле и в превью ссылки на бота. Лимиты Telegram: 512 и 120 символов.
 */
export const BOT_PROFILE: Record<Lang, { description: string; short: string }> = {
  en: {
    description:
      '🌿 The Holy Yoga — yoga in Tel Aviv on the beach, in the park and in the studio.\n\n' +
      '• Book a class in two taps and get a reminder before it starts\n' +
      '• Check the sea and the weather before outdoor practice\n' +
      '• Join the waitlist when a class is full\n' +
      '• Meditate and grow your yogi\n' +
      '• Teach with us: apply right in the app\n\n' +
      'Tap Start to open the schedule.',
    short: 'Yoga in Tel Aviv on the beach, in the park and in the studio. Book a class in two taps 🌿',
  },
  ru: {
    description:
      '🌿 The Holy Yoga — йога в Тель-Авиве: на пляже, в парке и в студии.\n\n' +
      '• Запись на занятие в два касания и напоминание перед началом\n' +
      '• Погода и море перед практикой на улице\n' +
      '• Лист ожидания, если мест нет\n' +
      '• Медитации и ваш йог, который растёт вместе с практикой\n' +
      '• Хотите вести занятия — подайте заявку прямо в приложении\n\n' +
      'Нажмите «Старт», чтобы открыть расписание.',
    short: 'Йога в Тель-Авиве на пляже, в парке и в студии. Запись в два касания 🌿',
  },
  he: {
    description:
      '🌿 The Holy Yoga — יוגה בתל אביב: על החוף, בפארק ובסטודיו.\n\n' +
      '• הרשמה לשיעור בשתי לחיצות ותזכורת לפני שמתחילים\n' +
      '• מזג אוויר וים לפני תרגול בחוץ\n' +
      '• רשימת המתנה כשהשיעור מלא\n' +
      '• מדיטציה והיוגי שלך שגדל איתך\n' +
      '• רוצים ללמד? הגישו בקשה ישירות באפליקציה\n\n' +
      'לחצו על התחל כדי לפתוח את מערכת השיעורים.',
    short: 'יוגה בתל אביב על החוף, בפארק ובסטודיו. הרשמה בשתי לחיצות 🌿',
  },
};

export function welcomeHtml(names: string, studio: string): string {
  return (
    `🌿 Welcome to ${escapeHtml(studio)}, ${names}!\n\n` +
    `Classes on the beach, in the park and in the studio — see this week's schedule and book your mat in two taps.`
  );
}

export async function configureBot(bot: Bot): Promise<void> {
  const userCommands = (lang: Lang) => {
    const c = messages[lang].commands;
    return [
      { command: 'start', description: c.start },
      { command: 'schedule', description: c.schedule },
      { command: 'my', description: c.my },
    ];
  };
  const adminCommands = [
    { command: 'preview_announcement', description: 'Post the weekly announcement now' },
    { command: 'whereami', description: 'Show chat & topic ids' },
  ];
  // en — без language_code (по умолчанию для всех остальных языков)
  const variants = LANGS.map((lang) => ({ lang, extra: lang === 'en' ? {} : { language_code: lang } }));

  for (const { lang, extra } of variants) {
    await bot.api.setMyCommands(userCommands(lang), { scope: { type: 'all_private_chats' }, ...extra });
  }
  // Профиль бота — только если текст поменялся (у этих методов строгий лимит частоты)
  for (const { lang, extra } of variants) {
    const p = BOT_PROFILE[lang];
    const cur = await bot.api.getMyDescription(extra).catch(() => null);
    if (cur?.description !== p.description) await bot.api.setMyDescription(p.description, extra).catch(() => undefined);
    const curShort = await bot.api.getMyShortDescription(extra).catch(() => null);
    if (curShort?.short_description !== p.short) await bot.api.setMyShortDescription(p.short, extra).catch(() => undefined);
  }
  await bot.api.setChatMenuButton({
    menu_button: { type: 'web_app', text: 'Book a Class', web_app: { url: config.WEBAPP_URL } },
  });

  // Админам — дополнительные команды в их личном чате.
  for (const adminId of config.adminIds) {
    for (const { lang, extra } of variants) {
      await bot.api
        .setMyCommands([...userCommands(lang), ...adminCommands], { scope: { type: 'chat', chat_id: adminId }, ...extra })
        .catch(() => undefined); // админ ещё не запускал бота
    }
  }
}
