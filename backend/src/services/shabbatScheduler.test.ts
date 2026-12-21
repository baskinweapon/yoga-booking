/**
 * Запуск: pnpm --filter backend test  (нужен .env; бот выключен — посты пишутся в лог).
 * Использует отдельную временную БД.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-test-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.GROUP_CHAT_ID = '-100123';
process.env.TOPIC_ANNOUNCEMENTS_ID = '10';
process.env.ANNOUNCE_DELAY_MIN = '20';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const sched = await import('./shabbatScheduler.js');
const { zonedToUtc } = await import('../lib/time.js');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'vinyasa', name: 'Vinyasa Flow' }).returning().all();
const [teacher] = db.insert(schema.teachers).values({ name: 'Noa Levi' }).returning().all();
const at = (local: string, capacity = 10) =>
  db.insert(schema.classes).values({
    styleId: style!.id, teacherId: teacher!.id, startsAt: zonedToUtc(local, 'Asia/Jerusalem'), durationMin: 60, capacity,
  }).run();

const silent = { info: () => {}, warn: () => {}, error: () => {} };

test('Havdalah for Tel Aviv, Sat 12 Dec 2026 is ~17:17 local (15:17 UTC)', () => {
  const h = sched.havdalahFor('2026-12-12');
  assert.equal(h.toISOString(), '2026-12-12T15:17:00.000Z');
});

test('Havdalah in summer (Sat 13 Jun 2026) is after 20:00 local', () => {
  const h = sched.havdalahFor('2026-06-13');
  const local = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(h);
  assert.ok(local >= '20:00' && local <= '20:30', local);
});

test('Yom Tov right after Shabbat: Havdalah moves to the end of the holiday', () => {
  // Pesach 2025: erev Pesach = Shabbat 12 Apr, Yom Tov until Sunday night 13 Apr
  const h = sched.havdalahFor('2025-04-12');
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(h), '2025-04-13');
  // Rosh Hashana 2026 (Sat 12 – Sun 13 Sep)
  const rh = sched.havdalahFor('2026-09-12');
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(rh), '2026-09-13');
});

test('slot = Havdalah + 20 min, week = following Sunday', () => {
  const slot = sched.currentSlot(new Date('2026-12-12T16:00:00Z'));
  assert.equal(slot.saturday, '2026-12-12');
  assert.equal(slot.weekStart, '2026-12-13');
  assert.equal(slot.postAt.toISOString(), '2026-12-12T15:37:00.000Z');
  // Среда — текущим остаётся прошлый Шаббат, следующим — ближайшая суббота
  assert.equal(sched.currentSlot(new Date('2026-12-16T10:00:00Z')).saturday, '2026-12-12');
  assert.equal(sched.nextSlot(new Date('2026-12-16T10:00:00Z')).saturday, '2026-12-19');
});

test('announcement lists Sun–Fri classes only, grouped by day', () => {
  at('2026-12-13T07:00');
  at('2026-12-13T19:30', 3);
  at('2026-12-18T08:30');
  at('2026-12-19T10:00'); // суббота — не должна попасть
  const a = sched.buildWeeklyAnnouncement('2026-12-13');
  assert.equal(a.classCount, 3);
  assert.match(a.html, /Sunday · 13 Dec/);
  assert.match(a.html, /Friday · 18 Dec/);
  assert.doesNotMatch(a.html, /Saturday/);
  assert.match(a.html, /3 spots left/);
  assert.match(a.html, /Shavua tov/);
});

test('scheduler posts exactly once per week, only inside the window', async () => {
  const before = new Date('2026-12-12T15:30:00Z'); // до Havdalah+20
  const due = new Date('2026-12-12T15:38:00Z');
  const tooLate = new Date('2026-12-13T05:00:00Z'); // > 12 ч

  assert.equal(await sched.runAnnouncementCheck(silent, before), 'idle');
  assert.equal(await sched.runAnnouncementCheck(silent, due), 'sent');
  assert.equal(await sched.runAnnouncementCheck(silent, new Date('2026-12-12T15:39:00Z')), 'idle');
  assert.equal(await sched.runAnnouncementCheck(silent, tooLate), 'idle');
  const rows = db.select().from(schema.scheduledPosts).all();
  assert.deepEqual(rows.map((r) => r.key), ['weekly-announcement:2026-12-13']);
});

test('empty week is not posted but marked', async () => {
  const due = new Date('2026-12-19T15:45:00Z'); // Sat 19 Dec, после Хавдалы+20
  assert.equal(await sched.runAnnouncementCheck(silent, due), 'skipped');
  const row = db.select().from(schema.scheduledPosts).all().find((r) => r.key.endsWith('2026-12-20'));
  assert.ok(row);
  assert.equal(row.messageId, null);
});

test('group posts stay in English and tag non-English classes compactly', async () => {
  const add = (local: string, languages: ('en' | 'he' | 'ru')[]) =>
    db.insert(schema.classes).values({
      styleId: style!.id, teacherId: teacher!.id, startsAt: zonedToUtc(local, 'Asia/Jerusalem'), durationMin: 60, capacity: 10, languages,
    }).returning().get();
  add('2027-01-03T07:00', ['en']);
  add('2027-01-04T07:00', ['ru']);
  const mixed = add('2027-01-05T07:00', ['he', 'en']);
  const a = sched.buildWeeklyAnnouncement('2027-01-03');
  assert.equal(a.classCount, 3);
  assert.match(a.html, /🗣 RU · 10 spots/);
  assert.match(a.html, /🗣 EN\/HE · 10 spots/);
  assert.equal(a.html.match(/🗣/g)?.length, 2); // английское занятие — без тега

  const { newClassPostHtml } = await import('./classAnnounce.js');
  const post = newClassPostHtml(mixed.id, 10);
  assert.match(post, /New class on the schedule/);
  assert.match(post, /Tue 5 Jan · 07:00 · 60 min · 🗣 EN\/HE/);
  assert.doesNotMatch(post, /English · עברית/);
});

test('weekly post: day blocks, price, map link, weather and a booking link per class', async () => {
  const { primeWeather } = await import('./weather.js');
  const [beach] = db.insert(schema.locations).values({
    name: 'Gordon Beach', address: 'Gordon Beach, Tel Aviv', mapsUrl: 'https://maps.google.com/?q=32.0833,34.7681', outdoor: true,
  }).returning().all();
  const start = zonedToUtc('2027-01-10T16:00', 'Asia/Jerusalem');
  const h = Math.floor(start.getTime() / 1000);
  primeWeather({ lat: 32.0833, lng: 34.7681 }, {
    time: [h - 3600, h, h + 3600], temp: [20, 21, 19], wind: [10, 12, 14], rain: [0, 10, 5], code: [1, 1, 2],
    sunsets: [h + 2700],
  }, start.getTime() - 86_400_000);
  db.insert(schema.classes).values({
    styleId: style!.id, teacherId: teacher!.id, startsAt: start, durationMin: 75, capacity: 12, price: 60, locationId: beach!.id,
  }).run();
  const a = sched.buildWeeklyAnnouncement('2027-01-10', start.getTime() - 86_400_000);
  assert.match(a.html, /<blockquote><b>16:00 · Vinyasa Flow<\/b> — Noa Levi · 75 min/);
  assert.match(a.html, /📍 <a href="https:\/\/maps\.google\.com[^"]*">Gordon Beach<\/a> · ⛅ 21° · 🌅 16:45/);
  assert.match(a.html, /💳 ₪60 · 12 spots · <a href="[^"]*">Book →<\/a>/);
  assert.match(a.html, /<b>1 class<\/b> · 🌊 1 outdoors · from ₪60/);
  assert.match(a.html, /🗓 <b>Sunday · 10 Jan<\/b>/);
});
