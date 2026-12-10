import { Bot } from 'grammy';
import { config } from '../config.js';
import { listMyBookings } from '../services/bookings.js';
import { setCanMessage, upsertTelegramUser } from '../services/users.js';
import { classBlock, openAppKeyboard } from './notify.js';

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

  bot.command('start', async (ctx) => {
    await ctx.reply(
      'Намасте 🙏\n\nЗдесь можно посмотреть расписание, записаться на занятие в одно касание и получить напоминание за 2 часа до начала.',
      { reply_markup: openAppKeyboard('Открыть расписание') },
    );
  });

  bot.command('schedule', async (ctx) => {
    await ctx.reply('Расписание на ближайшие две недели:', { reply_markup: openAppKeyboard() });
  });

  bot.command('my', async (ctx) => {
    if (!ctx.from) return;
    const items = listMyBookings(ctx.from.id);
    if (items.length === 0) {
      await ctx.reply('У вас пока нет предстоящих записей.', { reply_markup: openAppKeyboard('Выбрать занятие') });
      return;
    }
    const text = items
      .slice(0, 10)
      .map((b) =>
        classBlock({
          name: b.class.title ?? b.class.style.name,
          teacher: b.class.teacher.name,
          startsAt: new Date(b.class.startsAt),
          location: b.class.location,
        }) + (b.class.status === 'cancelled' ? '\n❌ <i>отменено студией</i>' : ''),
      )
      .join('\n\n');
    await ctx.reply(`Ваши записи:\n\n${text}`, { parse_mode: 'HTML', reply_markup: openAppKeyboard('Управлять записями') });
  });

  bot.on('message', async (ctx) => {
    await ctx.reply('Записаться и посмотреть расписание можно в приложении 👇', { reply_markup: openAppKeyboard() });
  });

  bot.catch((err) => {
    console.error('Bot error', err.error);
  });

  return bot;
}

/** Команды и кнопка меню — выставляются при каждом старте, чтобы не зависеть от ручной настройки. */
export async function configureBot(bot: Bot): Promise<void> {
  await bot.api.setMyCommands([
    { command: 'start', description: 'Начать' },
    { command: 'schedule', description: 'Расписание' },
    { command: 'my', description: 'Мои записи' },
  ]);
  await bot.api.setChatMenuButton({
    menu_button: { type: 'web_app', text: 'Записаться', web_app: { url: config.WEBAPP_URL } },
  });
}
