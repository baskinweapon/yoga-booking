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

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const g = await import('./gallery.js');
const { zonedToUtc } = await import('../lib/time.js');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'yin', name: 'Yin' }).returning().all();
db.insert(schema.users).values([{ id: 10, firstName: 'T', role: 'teacher' }, { id: 11, firstName: 'Other', role: 'teacher' }]).run();
const [teacher] = db.insert(schema.teachers).values({ name: 'Maya <3', telegramId: 10 }).returning().all();
const [beach] = db.insert(schema.locations).values({ name: 'Gordon Beach', mapsUrl: 'https://maps.example/g' }).returning().all();
const start = zonedToUtc('2031-06-02T19:00', 'Asia/Jerusalem');
const c = db.insert(schema.classes).values({ styleId: style!.id, teacherId: teacher!.id, locationId: beach!.id, startsAt: start, durationMin: 60, capacity: 10 }).returning().get();
const owner = { id: 10, role: 'teacher', teacherId: teacher!.id } as never;
const stranger = { id: 11, role: 'teacher', teacherId: 999 } as never;
const at = (ms: number) => start.getTime() + ms;

test('caption: class, teacher, day, place link, note — escaped', () => {
  const html = g.galleryCaption(c.id, '  Sunset <flow>  ');
  assert.match(html, /^📸 <b>Yin<\/b> with Maya &lt;3\n/);
  assert.match(html, /📍 <a href="https:\/\/maps\.example\/g">Gordon Beach<\/a>/);
  assert.match(html, /\n<i>Sunset &lt;flow&gt;<\/i>\n/);
  assert.match(html, /#TheHolyYoga$/);
  assert.doesNotMatch(g.galleryCaption(c.id, '   '), /<i>/);
});

test('window: only the class teacher, after start, up to 7 days, with a cooldown', () => {
  assert.throws(() => g.assertCanPostGallery(c.id, owner, at(-60_000)), /once the class has started/);
  assert.throws(() => g.assertCanPostGallery(c.id, stranger, at(60_000)));
  g.assertCanPostGallery(c.id, owner, at(60_000));
  assert.throws(() => g.assertCanPostGallery(c.id, owner, at(3_600_000 + 8 * 86_400_000)), /up to 7 days/);
  g.markGalleryPosted(c.id, 5, new Date(at(120_000)));
  assert.throws(() => g.assertCanPostGallery(c.id, owner, at(150_000)), /couple of minutes/);
  g.assertCanPostGallery(c.id, owner, at(120_000 + 3 * 60_000));
});
