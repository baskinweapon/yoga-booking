import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-test-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';
process.env.PUBLIC_URL = 'https://api.example.com';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const x = await import('./extras.js');
const { handleReminderAction } = await import('../services/reminderActions.js');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'vin', name: 'Vinyasa' }).returning().all();
const [teacher] = db.insert(schema.teachers).values({ name: 'Noa' }).returning().all();
const [beach] = db.insert(schema.locations).values({ name: 'Gordon Beach', address: 'Tel Aviv', outdoor: true, notes: 'Tower #4' }).returning().all();
const soon = Date.now() + 3 * 86_400_000;
const c1 = db.insert(schema.classes).values({ styleId: style!.id, teacherId: teacher!.id, locationId: beach!.id, startsAt: new Date(soon), durationMin: 60, capacity: 2, price: 60 }).returning().get();
const c2 = db.insert(schema.classes).values({ styleId: style!.id, teacherId: teacher!.id, startsAt: new Date(soon + 86_400_000), durationMin: 90, capacity: 10, price: 0, title: 'Full Moon Yin', kind: 'event' }).returning().get();
db.insert(schema.users).values({ id: 7001, firstName: 'Dana' }).run();
const b1 = db.insert(schema.bookings).values({ userId: 7001, classId: c1.id }).returning().get();
db.insert(schema.bookings).values({ userId: 7001, classId: c2.id }).run();

const buttons = (kb: { inline_keyboard: { text: string; url?: string; callback_data?: string }[][] }) => kb.inline_keyboard.flat();

test('/my: calendar link and cancel button per booking, confirm step, released', () => {
  const v = x.myBookingsView(7001, 'en')!;
  assert.match(v.html, /<b>1\.<\/b> .*Vinyasa/s);
  const b = buttons(v.keyboard);
  assert.equal(b.filter((k) => k.url?.startsWith('https://api.example.com/api/calendar/class/')).length, 2);
  assert.ok(b.some((k) => k.callback_data === `my:c:${b1.id}`));
  const ask = buttons(x.myBookingsView(7001, 'en', b1.id)!.keyboard);
  assert.ok(ask.some((k) => k.callback_data === `my:y:${b1.id}`));
  assert.ok(!ask.some((k) => k.callback_data === `my:c:${b1.id}`));
  assert.ok(x.MY_CALLBACK_RE.test(`my:y:${b1.id}`));
  assert.equal(handleReminderAction('yes', b1.id, 7001).kind, 'released');
  assert.doesNotMatch(x.myBookingsView(7001, 'en')!.html, /Vinyasa — /);
});

test('inline results: search, localized invite, t.me booking link', () => {
  const all = x.inlineClassResults('', 'ru');
  assert.equal(all.length, 2);
  assert.match((all[0]!.input_message_content as { message_text: string }).message_text, /Пойдём на йогу\?/);
  const kb = all[0]!.reply_markup!.inline_keyboard[0]![0] as { url: string };
  // без запущенного бота (тесты) ссылка падает на WEBAPP_URL; в проде — t.me/<bot>?startapp=class_<id>
  assert.ok(/startapp=class_/.test(kb.url) || kb.url === process.env.WEBAPP_URL, kb.url);
  assert.deepEqual(x.inlineClassResults('moon', 'en').map((r) => r.id), [`class-${c2.id}`]);
  assert.deepEqual(x.inlineClassResults('gordon', 'en').map((r) => r.id), [`class-${c1.id}`]);
});

test('FAQ: places with map links, prices from the schedule', () => {
  const where = x.faqWhereHtml('en');
  assert.match(where, /🌊 <a href="https:\/\/www\.google\.com\/maps[^"]+"><b>Gordon Beach<\/b><\/a>\nTel Aviv\n<i>Tower #4<\/i>/);
  const prices = x.faqPricesHtml('en');
  assert.match(prices, /Classes: ₪60/);
  assert.match(prices, /free/);
  assert.doesNotMatch(prices, /Workshops/);
  assert.match(x.faqPricesHtml('he'), /₪60/);
});
