/** Заявки «стать учителем»: подача, повтор, решение, карточка учителя из заявки; права админов группы. */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-apps-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.ADMIN_IDS = '100';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const { upsertTelegramUser } = await import('./users.js');
const apps = await import('./teacherApplications.js');
const groupAdmins = await import('./groupAdmins.js');
const { AppError } = await import('../lib/errors.js');
const { eq } = await import('drizzle-orm');

runMigrations();
upsertTelegramUser({ id: 100, first_name: 'Studio' });
upsertTelegramUser({ id: 200, first_name: 'Maya', username: 'maya' });
upsertTelegramUser({ id: 300, first_name: 'Dan' });
upsertTelegramUser({ id: 900, first_name: 'Group Admin' });

const form = {
  name: 'Maya Levi',
  styles: 'Hatha, Yin',
  languages: ['en' as const, 'he' as const],
  about: 'I have been teaching gentle hatha on the beach for five years.',
  experience: 'RYT-200',
};
const conflict = (fn: () => unknown) =>
  assert.throws(fn, (e: unknown) => e instanceof AppError && e.statusCode === 409);

test('a student applies once; a second application waits for the first', () => {
  assert.equal(apps.myApplication(200), null);
  const a = apps.submitApplication(200, form);
  assert.equal(a.status, 'pending');
  assert.equal(a.username, 'maya');
  assert.deepEqual(apps.listPendingApplications().map((x) => x.id), [a.id]);
  conflict(() => apps.submitApplication(200, form));
  assert.equal(apps.myApplication(200)?.id, a.id);
});

test('approving makes a teacher and fills the teacher card from the application', () => {
  const a = apps.listPendingApplications()[0]!;
  const r = apps.decideApplication(a.id, true, 100);
  assert.equal(r.kind, 'decided');
  assert.equal(r.application.status, 'approved');

  const user = db.select().from(schema.users).where(eq(schema.users.id, 200)).get()!;
  assert.equal(user.role, 'teacher');
  const card = db.select().from(schema.teachers).where(eq(schema.teachers.telegramId, 200)).get()!;
  assert.equal(card.name, 'Maya Levi');
  assert.equal(card.bio, form.about);
  assert.equal(card.tagline, 'Hatha, Yin');
  assert.deepEqual(card.languages, ['en', 'he']);
  assert.deepEqual(card.certifications, ['RYT-200']);

  // второй админ нажал позже — «уже принято», ничего не меняется
  assert.equal(apps.decideApplication(a.id, false, 900).kind, 'already');
  assert.equal(apps.listPendingApplications().length, 0);
  // учитель заявку не подаёт
  conflict(() => apps.submitApplication(200, form));
});

test('a declined student can apply again later', () => {
  const a = apps.submitApplication(300, { ...form, name: 'Dan' });
  const r = apps.decideApplication(a.id, false, 100);
  assert.equal(r.application.status, 'rejected');
  const user = db.select().from(schema.users).where(eq(schema.users.id, 300)).get()!;
  assert.equal(user.role, 'student');
  assert.equal(apps.myApplication(300)?.status, 'rejected');
  assert.equal(apps.submitApplication(300, { ...form, name: 'Dan' }).status, 'pending');
});

test('studio admins and admins of the group manage the team, others do not', async () => {
  groupAdmins.setGroupAdminsForTest([900]);
  assert.equal(await groupAdmins.canManageTeam(100), true, 'ADMIN_IDS');
  assert.equal(await groupAdmins.canManageTeam(900), true, 'group admin');
  assert.equal(await groupAdmins.canManageTeam(300), false, 'student');
  assert.deepEqual((await groupAdmins.teamManagerIds()).sort(), [100, 900]);
});
