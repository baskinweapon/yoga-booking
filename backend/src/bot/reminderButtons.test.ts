/**
 * Обработчик кнопок напоминания в самом боте: фейковые нажатия (update) → какие вызовы уходят в Telegram API.
 * Сеть не используется — все запросы перехватываются.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-rbot-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.ADMIN_IDS = '100';
process.env.BOT_TOKEN = '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';
process.env.LATE_CANCEL_MINUTES = '180';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const { upsertTelegramUser } = await import('../services/users.js');
const bookingsSvc = await import('../services/bookings.js');
const waitlist = await import('../services/waitlist.js');
const { createBot } = await import('./bot.js');
const { eq } = await import('drizzle-orm');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'flow', name: 'Flow' }).returning().all();
const [teacher] = db.insert(schema.teachers).values({ name: 'Noa' }).returning().all();
const student = upsertTelegramUser({ id: 701, first_name: 'Student' });
const waiter = upsertTelegramUser({ id: 702, first_name: 'Waiter' });

// занятие через 5 часов на 1 место: студент записан, второй — в очереди
const cls = db
  .insert(schema.classes)
  .values({ styleId: style!.id, teacherId: teacher!.id, startsAt: new Date(Date.now() + 5 * 3_600_000), capacity: 1, durationMin: 60 })
  .returning()
  .get();
const booking = bookingsSvc.bookClass(student.id, cls.id);
waitlist.joinWaitlist(waiter.id, cls.id);

const calls: { method: string; payload: Record<string, unknown> }[] = [];
const bot = createBot();
bot.botInfo = {
  id: 1, is_bot: true, first_name: 'Test', username: 'test_bot',
  can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false,
  can_connect_to_business: false, has_main_web_app: false,
} as typeof bot.botInfo;
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, payload: payload as Record<string, unknown> });
  return { ok: true, result: true } as never;
});

let updateId = 1;
async function press(data: string, fromId = student.id, languageCode?: string) {
  calls.length = 0;
  await bot.handleUpdate({
    update_id: updateId++,
    callback_query: {
      id: String(updateId),
      from: { id: fromId, is_bot: false, first_name: 'X', ...(languageCode ? { language_code: languageCode } : {}) },
      chat_instance: '1',
      data,
      message: { message_id: 5, date: 0, chat: { id: fromId, type: 'private', first_name: 'X' }, text: 'reminder' },
    },
  });
  return calls.map((c) => c.method);
}
const answer = () => calls.find((c) => c.method === 'answerCallbackQuery')!.payload;
const buttons = () =>
  ((calls.find((c) => c.method.startsWith('editMessage'))!.payload.reply_markup as { inline_keyboard: { text: string }[][] })
    .inline_keyboard.flat().map((b) => b.text));

test('reminder buttons drive the booking through Telegram calls', async () => {
  assert.deepEqual(await press(`rm:ok:${booking.id}`, waiter.id), ['answerCallbackQuery']);
  assert.match(String(answer().text), /isn't for you/);

  assert.deepEqual(await press(`rm:ok:${booking.id}`), ['editMessageReplyMarkup', 'answerCallbackQuery']);
  assert.deepEqual(buttons(), ["✓ You're coming", "Can't make it", 'Manage Booking']);

  await press(`rm:no:${booking.id}`);
  assert.deepEqual(buttons(), ['Yes, release my spot', 'Keep my spot', 'Manage Booking']);

  await press(`rm:keep:${booking.id}`);
  assert.deepEqual(buttons(), ["✓ You're coming", "Can't make it", 'Manage Booking']);

  await press(`rm:no:${booking.id}`);
  assert.deepEqual(await press(`rm:yes:${booking.id}`), ['editMessageText', 'answerCallbackQuery']);
  const edited = calls[0]!.payload;
  assert.match(String(edited.text), /Your spot has been released/);
  assert.equal(edited.parse_mode, 'HTML');

  // место ушло первому в очереди (до начала > 2 ч — автозапись)
  const active = db.select().from(schema.bookings).where(eq(schema.bookings.classId, cls.id)).all().filter((b) => b.status === 'active');
  assert.deepEqual(active.map((b) => [b.userId, b.fromWaitlist]), [[waiter.id, true]]);

  // повторное нажатие на старую кнопку — подсказка и кнопки убираются
  assert.deepEqual(await press(`rm:yes:${booking.id}`), ['editMessageReplyMarkup', 'answerCallbackQuery']);
  assert.equal(answer().show_alert, true);
});

test('a Russian-speaking student gets localized buttons, toasts and the edited message', async () => {
  const ruStudent = upsertTelegramUser({ id: 703, first_name: 'Аня', language_code: 'ru' });
  const ruClass = db
    .insert(schema.classes)
    .values({
      styleId: style!.id, teacherId: teacher!.id, startsAt: new Date(Date.now() + 5 * 3_600_000), capacity: 5, durationMin: 60,
      languages: ['ru', 'en'],
    })
    .returning()
    .get();
  const b = bookingsSvc.bookClass(ruStudent.id, ruClass.id);

  await press(`rm:ok:${b.id}`, ruStudent.id, 'ru');
  assert.deepEqual(buttons(), ['✓ Вы придёте', 'Не смогу', 'Моя запись']);
  assert.match(String(answer().text), /до встречи на коврике/);

  await press(`rm:no:${b.id}`, ruStudent.id, 'ru');
  assert.deepEqual(buttons(), ['Да, освободить место', 'Оставить место', 'Моя запись']);
  assert.match(String(answer().text), /Освободить место\?/);

  // чужая кнопка — ответ на языке нажавшего (иврит)
  await press(`rm:ok:${b.id}`, 704, 'he');
  assert.equal(answer().text, 'הכפתור הזה לא מיועד לכם 🙂');

  await press(`rm:yes:${b.id}`, ruStudent.id, 'ru');
  const edited = calls.find((c) => c.method === 'editMessageText')!.payload;
  assert.match(String(edited.text), /Ваше место освобождено/);
  assert.match(String(edited.text), /🗣 English · Русский/);
  assert.match(String(edited.text), /60 мин/);
  assert.deepEqual(buttons(), ['Выбрать другое занятие']);
  assert.equal(answer().text, 'Место освобождено 🙏');
});

test('reminder DM goes out in the student language with localized date and class languages', async () => {
  const { notifyReminder } = await import('./notify.js');
  const { setCanMessage, setUiLang } = await import('../services/users.js');
  const heStudent = upsertTelegramUser({ id: 705, first_name: 'Noa' });
  setCanMessage(heStudent.id, true);
  setUiLang(heStudent.id, 'he');
  const heClass = db
    .insert(schema.classes)
    .values({
      styleId: style!.id, teacherId: teacher!.id, startsAt: new Date(Date.now() + 2 * 3_600_000), capacity: 5, durationMin: 75,
      languages: ['he'],
    })
    .returning()
    .get();
  const b = bookingsSvc.bookClass(heStudent.id, heClass.id);

  const logged: string[] = [];
  const orig = console.info;
  console.info = (...args: unknown[]) => void logged.push(args.map(String).join(' '));
  try {
    assert.equal(await notifyReminder(heStudent.id, heClass.id, b.id), 'sent');
  } finally {
    console.info = orig;
  }
  const out = logged.join('\n');
  assert.match(out, /תזכורת עדינה/);
  assert.match(out, /🗣 עברית/);
  assert.match(out, /75 דק׳/);
  assert.match(out, /יום /); // день недели на иврите
  assert.match(out, /\[אגיע 🙏\] \[לא אוכל להגיע\] \[ניהול ההרשמה\]/);
});
