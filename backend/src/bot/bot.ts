import { Bot, type Context } from 'grammy';
import { config } from '../config.js';
import { isAdminId } from '../middleware/auth.js';
import { listMyBookings } from '../services/bookings.js';
import { mapsHref } from '../services/locations.js';
import { nextSlot, publishWeeklyAnnouncement, upcomingWeekStart } from '../services/shabbatScheduler.js';
import { setCanMessage, upsertTelegramUser } from '../services/users.js';
import { GroupNotConfiguredError, isGroupConfigured } from './group.js';
import { redeemInvite, INVITE_PREFIX, type RedeemResult } from '../services/team.js';
import { classBlock, escapeHtml, loadClassInfo, notifyTeacherWelcome, openAppKeyboard, reminderKeyboard } from './notify.js';
import { fillWaitlistAndNotify, type Log } from '../routes/common.js';
import { handleReminderAction, REMINDER_CALLBACK_RE, type ReminderAction } from '../services/reminderActions.js';

/** Логгер для фоновых задач из обработчиков бота. */
const botLog = {
  info: (obj: unknown, msg?: string) => console.info(msg ?? '', obj),
  error: (obj: unknown, msg?: string) => console.error(msg ?? '', obj),
} as Log;

const lateLabel = () => {
  const m = config.LATE_CANCEL_MINUTES;
  return m % 60 === 0 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} minutes`;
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

    switch (r.kind) {
      case 'not-yours':
        await ctx.answerCallbackQuery({ text: "This button isn't for you 🙂" });
        return;
      case 'gone':
        await quiet(ctx.editMessageReplyMarkup({ reply_markup: openAppKeyboard('Open Schedule') }));
        await ctx.answerCallbackQuery({ text: r.toast, show_alert: true });
        return;
      case 'buttons':
        await quiet(ctx.editMessageReplyMarkup({ reply_markup: reminderKeyboard(bookingId, { confirmed: r.confirmed }) }));
        await ctx.answerCallbackQuery({ text: r.toast });
        return;
      case 'ask-release':
        await quiet(ctx.editMessageReplyMarkup({ reply_markup: reminderKeyboard(bookingId, { askRelease: true }) }));
        await ctx.answerCallbackQuery({
          text: r.late
            ? `Class starts in less than ${lateLabel()}, so this counts as a late cancellation. Release your spot?`
            : 'Release your spot? Someone from the waitlist can take it.',
          show_alert: r.late,
        });
        return;
      case 'released': {
        fillWaitlistAndNotify(r.classId, botLog);
        const info = loadClassInfo(r.classId);
        const text =
          `🍃 <b>Your spot has been released</b>\n\n${info ? classBlock(info) : ''}\n\n` +
          `Thank you for letting us know — it means someone else gets to practise. Hope to see you at another class soon.`;
        await quiet(
          ctx.editMessageText(text, {
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true },
            reply_markup: openAppKeyboard('Find Another Class'),
          }),
        );
        await ctx.answerCallbackQuery({ text: 'Spot released 🙏' });
        return;
      }
    }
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

    // Инвайт преподавателя: t.me/<bot>?start=invite_<token>
    if (payload.startsWith(INVITE_PREFIX)) {
      const user = upsertTelegramUser(ctx.from);
      const result = redeemInvite(payload.slice(INVITE_PREFIX.length), user);
      const replies: Record<RedeemResult, string> = {
        granted: '',
        already: `🪷 You're already part of the ${escapeHtml(config.STUDIO_NAME)} team — your Teacher Studio is waiting in the app.`,
        invalid: "🍃 This invite link isn't valid. Please ask the studio for a fresh one.",
        expired: '🍃 This invite link has expired. Please ask the studio for a fresh one.',
        used: '🍃 This invite link has already been used. Please ask the studio for a new one.',
      };
      if (result === 'granted') {
        await notifyTeacherWelcome(user.id);
      } else {
        await ctx.reply(replies[result], {
          parse_mode: 'HTML',
          reply_markup: openAppKeyboard(result === 'already' ? 'Open Teacher Studio' : 'Open the App'),
        });
      }
      return;
    }

    await ctx.reply(
      `🙏 <b>Welcome to ${escapeHtml(config.STUDIO_NAME)}</b>\n\n` +
        `Browse the week's classes, book your spot in a single tap, and we'll send you a gentle reminder ` +
        `before class begins.\n\nYour mat is waiting 🌿`,
      { parse_mode: 'HTML', reply_markup: openAppKeyboard('Open Schedule ✨') },
    );
  });

  dm.command('schedule', async (ctx) => {
    await ctx.reply("Here's what's on the mat for the next two weeks:", { reply_markup: openAppKeyboard() });
  });

  dm.command('my', async (ctx) => {
    const items = listMyBookings(ctx.from.id);
    if (items.length === 0) {
      await ctx.reply("You don't have any upcoming classes yet. Find one that feels right for you 🌿", {
        reply_markup: openAppKeyboard('Find a Class'),
      });
      return;
    }
    const text = items
      .slice(0, 10)
      .map(
        (b) =>
          classBlock({
            name: b.class.title ?? b.class.style.name,
            teacher: b.class.teacher.name,
            startsAt: new Date(b.class.startsAt),
            durationMin: b.class.durationMin,
            location: b.class.location,
            address: b.class.place?.address ?? null,
            mapsUrl: b.class.place ? (b.class.place.mapsUrl ?? mapsHref(b.class.place)) : null,
          }) + (b.class.status === 'cancelled' ? '\n🍂 <i>Cancelled by the studio</i>' : ''),
      )
      .join('\n\n');
    await ctx.reply(`<b>Your upcoming classes</b>\n\n${text}`, {
      parse_mode: 'HTML',
      reply_markup: openAppKeyboard('Manage Bookings'),
    });
  });

  dm.on('message', async (ctx) => {
    await ctx.reply('You can browse the schedule and book your class right here 👇', {
      reply_markup: openAppKeyboard(),
    });
  });

  // В группах бот молчит на обычные сообщения.

  bot.catch((err) => {
    console.error('Bot error', err.error);
  });

  return bot;
}

/** Команды и кнопка меню — выставляются при каждом старте, чтобы не зависеть от ручной настройки. */
export async function configureBot(bot: Bot): Promise<void> {
  const userCommands = [
    { command: 'start', description: 'Welcome & open the app' },
    { command: 'schedule', description: 'Class schedule' },
    { command: 'my', description: 'My bookings' },
  ];
  await bot.api.setMyCommands(userCommands, { scope: { type: 'all_private_chats' } });
  await bot.api.setChatMenuButton({
    menu_button: { type: 'web_app', text: 'Book a Class', web_app: { url: config.WEBAPP_URL } },
  });

  // Админам — дополнительные команды в их личном чате.
  for (const adminId of config.adminIds) {
    await bot.api
      .setMyCommands(
        [
          ...userCommands,
          { command: 'preview_announcement', description: 'Post the weekly announcement now' },
          { command: 'whereami', description: 'Show chat & topic ids' },
        ],
        { scope: { type: 'chat', chat_id: adminId } },
      )
      .catch(() => undefined); // админ ещё не запускал бота
  }
}
