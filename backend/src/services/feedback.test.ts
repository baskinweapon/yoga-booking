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
const fb = await import('./feedback.js');
const { runFeedbackPass } = await import('./reminderCron.js');
const { listAttendees } = await import('./classes.js');
const { zonedToUtc } = await import('../lib/time.js');
const { eq } = await import('drizzle-orm');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'hatha', name: 'Hatha' }).returning().all();
db.insert(schema.users).values([
  { id: 1, firstName: 'Teacher', canMessage: true, role: 'teacher' },
  { id: 2, firstName: 'Ann', canMessage: true },
  { id: 3, firstName: 'Ben', canMessage: true },
  { id: 4, firstName: 'Cat', canMessage: true },
  { id: 5, firstName: 'Dov', canMessage: false },
]).run();
const [teacher] = db.insert(schema.teachers).values({ name: 'Noa', telegramId: 1 }).returning().all();
const at = (local: string) => zonedToUtc(local, 'Asia/Jerusalem');
const cls = (local: string) =>
  db.insert(schema.classes).values({ styleId: style!.id, teacherId: teacher!.id, startsAt: at(local), durationMin: 60, capacity: 10 }).returning().get();
const book = (userId: number, classId: number, extra: Partial<typeof schema.bookings.$inferInsert> = {}) =>
  db.insert(schema.bookings).values({ userId, classId, ...extra }).returning().get();

const yesterday = cls('2031-05-05T18:00');
const older = cls('2031-05-03T18:00');
const bAnn = book(2, yesterday.id);
book(3, yesterday.id, { attendance: 'no_show' }); // не пришёл — не спрашиваем
book(1, yesterday.id); // сам преподаватель
book(5, yesterday.id); // бот не может написать
const bCat = book(4, yesterday.id);
book(2, older.id); // позавчерашнее и старше — не спрашиваем

test('asks only the next day after 10:00, only the right people, once', async () => {
  assert.deepEqual(fb.dueFeedback(at('2031-05-06T09:30')), []);
  const due = fb.dueFeedback(at('2031-05-06T10:15'));
  assert.deepEqual(due.map((d) => d.userId).sort(), [2, 4]);
  assert.equal(await runFeedbackPass(at('2031-05-06T10:15')), 2);
  assert.deepEqual(fb.dueFeedback(at('2031-05-06T12:00')), []);
});

test('mood, then the next message is the comment; teacher sees both', () => {
  const now = at('2031-05-06T11:00').getTime();
  assert.equal(fb.handleFeedbackTap('good', bAnn.id, 3, 900, now).kind, 'not-yours');
  assert.deepEqual(fb.handleFeedbackTap('bad', bAnn.id, 2, 900, now), { kind: 'saved', classId: yesterday.id, mood: 'bad' });
  const c = fb.takeComment(2, '  Music was too loud  ', undefined, now + 60_000)!;
  assert.equal(c.comment, 'Music was too loud');
  assert.equal(c.mood, 'bad');
  // окно закрыто — следующее сообщение уже не комментарий
  assert.equal(fb.takeComment(2, 'hello', undefined, now + 120_000), null);
  // но ответом на вопрос — можно уточнить
  assert.equal(fb.takeComment(2, 'Otherwise lovely', 900, now + 180_000)!.comment, 'Otherwise lovely');
  const list = listAttendees(yesterday.id, { id: 1, role: 'admin', teacherId: teacher!.id } as never);
  const ann = list.find((a) => a.userId === 2)!;
  assert.deepEqual(ann.feedback, { mood: 'bad', comment: 'Otherwise lovely' });
  assert.equal(list.find((a) => a.userId === 4)!.feedback, null);
});

test('comment window expires after two hours', () => {
  const now = at('2031-05-06T11:00').getTime();
  fb.handleFeedbackTap('ok', bCat.id, 4, 901, now);
  assert.equal(fb.takeComment(4, 'late note', undefined, now + fb.COMMENT_WINDOW_MS + 1), null);
});

test('opt-out stops future questions', async () => {
  assert.equal(fb.handleFeedbackTap('off', bCat.id, 4, 901).kind, 'opted-out');
  assert.equal(db.select().from(schema.users).where(eq(schema.users.id, 4)).get()!.feedbackOptOut, true);
  const next = cls('2031-05-10T08:00');
  book(4, next.id);
  book(2, next.id);
  assert.deepEqual(fb.dueFeedback(at('2031-05-11T10:30')).map((d) => d.userId), [2]);
});
