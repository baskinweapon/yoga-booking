import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-test-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.GROUP_CHAT_ID = '-100123';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const sync = await import('./groupSync.js');
const sched = await import('./shabbatScheduler.js');
const { zonedToUtc } = await import('../lib/time.js');
const { BOT_PROFILE, welcomeHtml } = await import('../bot/bot.js');
const { eq } = await import('drizzle-orm');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'yin', name: 'Yin' }).returning().all();
const [teacher] = db.insert(schema.teachers).values({ name: 'Maya Shapiro' }).returning().all();
const add = (local: string, capacity = 10) =>
  db.insert(schema.classes).values({
    styleId: style!.id, teacherId: teacher!.id, startsAt: zonedToUtc(local, 'Asia/Jerusalem'), durationMin: 60, capacity,
  }).returning().get();

test('class post follows the class: spots, then cancelled without a button', () => {
  const c = add('2030-03-04T09:00', 1);
  assert.match(sync.classPostState(c.id)!.html, /1 spot available/);
  db.insert(schema.users).values({ id: 501, firstName: 'A' }).run();
  db.insert(schema.bookings).values({ userId: 501, classId: c.id, createdAt: new Date() }).run();
  assert.match(sync.classPostState(c.id)!.html, /Fully booked — join the waitlist/);
  db.update(schema.classes).set({ status: 'cancelled', cancelReason: 'Teacher is sick' }).where(eq(schema.classes.id, c.id)).run();
  const s = sync.classPostState(c.id)!;
  assert.equal(s.open, false);
  assert.match(s.html, /❌ <b>This class is cancelled<\/b>\n<i>Teacher is sick<\/i>/);
});

test('weekly post refresh keeps cancelled classes, struck through', () => {
  add('2030-03-10T08:00');
  const gone = add('2030-03-11T08:00');
  db.update(schema.classes).set({ status: 'cancelled' }).where(eq(schema.classes.id, gone.id)).run();
  const first = sched.buildWeeklyAnnouncement('2030-03-10');
  assert.equal(first.classCount, 1);
  assert.doesNotMatch(first.html, /Cancelled/);
  const refreshed = sched.buildWeeklyAnnouncement('2030-03-10', Date.now(), { showCancelled: true });
  assert.equal(refreshed.classCount, 1);
  assert.match(refreshed.html, /<s>08:00 · Yin — Maya Shapiro<\/s>\n❌ <i>Cancelled<\/i>/);
  assert.match(refreshed.html, /<b>1 class<\/b>/);
});

test('sync without a bot changes nothing and does not throw', async () => {
  db.insert(schema.scheduledPosts).values({ key: 'weekly-announcement:2030-03-10', sentAt: new Date(), messageId: 77 }).run();
  sync.rememberClassPost(1, 88);
  assert.equal(await sync.syncGroupPosts({ warn: () => {} }, new Date('2030-03-12T10:00:00Z')), 0);
});

test('bot profile texts fit Telegram limits; welcome names are escaped', () => {
  for (const p of Object.values(BOT_PROFILE)) {
    assert.ok(p.description.length <= 512, p.description.length + '');
    assert.ok(p.short.length <= 120, p.short.length + '');
  }
  assert.match(welcomeHtml('<b>Anna</b>', 'The Holy Yoga'), /^🌿 Welcome to The Holy Yoga, <b>Anna<\/b>!/);
});
