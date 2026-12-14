/**
 * Кнопки в напоминании: «I'm coming», «Can't make it» → «Yes, release» / «Keep my spot».
 * Отдельная временная БД, бот выключен, время передаётся явно.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-remind-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.ADMIN_IDS = '100';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';
process.env.LATE_CANCEL_MINUTES = '180';
process.env.CANCEL_DEADLINE_MINUTES = '0';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const { upsertTelegramUser } = await import('./users.js');
const team = await import('./team.js');
const bookingsSvc = await import('./bookings.js');
const classesSvc = await import('./classes.js');
const { handleReminderAction, REMINDER_CALLBACK_RE, reminderCallback } = await import('./reminderActions.js');
const { reminderKeyboard } = await import('../bot/notify.js');
const { eq } = await import('drizzle-orm');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'yin', name: 'Yin' }).returning().all();
const [teacher] = db.insert(schema.teachers).values({ name: 'Maya' }).returning().all();
const admin = upsertTelegramUser({ id: 100, first_name: 'Owner' });
const adminActor = { id: admin.id, role: admin.role, teacherId: team.teacherIdFor(admin.id) };
const student = upsertTelegramUser({ id: 601, first_name: 'Student' });
const stranger = upsertTelegramUser({ id: 602, first_name: 'Stranger' });

const NOW = Date.UTC(2030, 0, 7, 8, 0);
const H = 3_600_000;

function bookedClass(hours: number) {
  const cls = db
    .insert(schema.classes)
    .values({ styleId: style!.id, teacherId: teacher!.id, startsAt: new Date(NOW + hours * H), capacity: 5, durationMin: 60 })
    .returning()
    .get();
  const booking = bookingsSvc.bookClass(student.id, cls.id, NOW - H);
  return { cls, booking };
}
const bookingRow = (id: number) => db.select().from(schema.bookings).where(eq(schema.bookings.id, id)).get()!;

test('callback data fits the pattern and the keyboard changes with state', () => {
  assert.match(reminderCallback('ok', 12345), REMINDER_CALLBACK_RE);
  assert.ok(reminderCallback('keep', 99999999).length <= 64); // лимит Telegram
  const texts = (kb: ReturnType<typeof reminderKeyboard>) => kb.inline_keyboard.flat().map((b) => b.text);
  assert.deepEqual(texts(reminderKeyboard(1)), ["I'm coming 🙏", "Can't make it", 'Manage Booking']);
  assert.deepEqual(texts(reminderKeyboard(1, { confirmed: true })), ["✓ You're coming", "Can't make it", 'Manage Booking']);
  assert.deepEqual(texts(reminderKeyboard(1, { askRelease: true })), ['Yes, release my spot', 'Keep my spot', 'Manage Booking']);
  // язык кнопок — язык ученика; callback data не меняется
  const ru = reminderKeyboard(1, {}, 'ru');
  assert.deepEqual(texts(ru), ['Я приду 🙏', 'Не смогу', 'Моя запись']);
  assert.deepEqual(texts(reminderKeyboard(1, { askRelease: true }, 'he')), ['כן, לשחרר את המקום', 'להשאיר את המקום', 'ניהול ההרשמה']);
  assert.deepEqual(
    ru.inline_keyboard.flat().map((b) => ('callback_data' in b ? b.callback_data : null)),
    reminderKeyboard(1).inline_keyboard.flat().map((b) => ('callback_data' in b ? b.callback_data : null)),
  );
});

test("I'm coming marks the booking confirmed; the teacher sees it", () => {
  const { cls, booking } = bookedClass(2);
  assert.deepEqual(handleReminderAction('ok', booking.id, stranger.id, NOW), { kind: 'not-yours' });
  const r = handleReminderAction('ok', booking.id, student.id, NOW);
  assert.equal(r.kind, 'buttons');
  assert.ok(bookingRow(booking.id).confirmedAt);
  const [a] = classesSvc.listAttendees(cls.id, adminActor, NOW);
  assert.equal(a!.confirmed, true);
  // повторное нажатие ничего не ломает
  assert.deepEqual(handleReminderAction('keep', booking.id, student.id, NOW), {
    kind: 'buttons',
    confirmed: true,
    toast: 'kept',
  });
});

test("Can't make it asks first, then releases the spot (late cancel inside 3h)", () => {
  const { cls, booking } = bookedClass(2);
  assert.deepEqual(handleReminderAction('no', booking.id, student.id, NOW), { kind: 'ask-release', late: true });
  assert.equal(bookingRow(booking.id).status, 'active'); // одного «no» мало
  assert.deepEqual(handleReminderAction('yes', booking.id, stranger.id, NOW), { kind: 'not-yours' });
  assert.deepEqual(handleReminderAction('yes', booking.id, student.id, NOW), { kind: 'released', classId: cls.id, late: true });
  const row = bookingRow(booking.id);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.lateCancel, true);
  // старые кнопки в сообщении больше ничего не делают
  assert.equal(handleReminderAction('yes', booking.id, student.id, NOW).kind, 'gone');
  assert.equal(handleReminderAction('ok', booking.id, student.id, NOW).kind, 'gone');
});

test('not late far from class; buttons stop working once class starts or is cancelled', () => {
  const far = bookedClass(5);
  assert.deepEqual(handleReminderAction('no', far.booking.id, student.id, NOW), { kind: 'ask-release', late: false });
  assert.deepEqual(handleReminderAction('ok', far.booking.id, student.id, NOW + 6 * H), {
    kind: 'gone',
    toast: 'class-started',
  });

  const cancelledByStudio = bookedClass(3);
  classesSvc.deleteOrCancelClass(cancelledByStudio.cls.id, 'Rain', adminActor);
  assert.deepEqual(handleReminderAction('yes', cancelledByStudio.booking.id, student.id, NOW), {
    kind: 'gone',
    toast: 'class-cancelled',
  });
  assert.equal(handleReminderAction('ok', 999_999, student.id, NOW).kind, 'gone');
});
