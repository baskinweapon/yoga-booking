/** Сообщение о новом уровне йога: один раз на уровень, старым пользователям — без сообщения. */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-lvl-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL = 'https://example.org/app/';

const { db, runMigrations } = await import('../db/client.js');
const { users } = await import('../db/schema.js');
const { eq } = await import('drizzle-orm');
const { upsertTelegramUser, setCanMessage } = await import('./users.js');
const med = await import('./meditations.js');
const lvl = await import('./yogiLevel.js');
runMigrations();

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-10T08:00:00Z');
/** Медитация, засчитанная в день T0 + d дней */
const meditate = (userId: number, d: number) => {
  const at = T0 + d * DAY;
  const { id } = med.startMeditation(userId, 'bowls', 60, at);
  med.finishMeditation(userId, id, at + 60_000);
  return at + 60_000;
};
/** Перехватить «отправленные» сообщения (без бота они пишутся в console.info) */
async function capture<T>(fn: () => Promise<T>) {
  const out: string[] = [];
  const orig = console.info;
  console.info = (s: string) => out.push(s);
  try {
    return { r: await fn(), out };
  } finally {
    console.info = orig;
  }
}

test('формула уровней совпадает с приложением', () => {
  assert.deepEqual([0, 1, 2, 3, 5, 6, 10, 15].map(lvl.levelFor), [1, 2, 2, 3, 3, 4, 5, 6]);
  assert.equal(lvl.yogiTabUrl(), 'https://example.org/app/?tab=yogi');
});

test('новый уровень — одно сообщение со списком наград, повтор — без сообщения', async () => {
  const u = upsertTelegramUser({ id: 701, first_name: 'Lev' });
  setCanMessage(u.id, true);
  const now = meditate(u.id, 0);
  const a = await capture(() => lvl.checkYogiLevel(u.id, now));
  assert.equal(a.r, 'sent');
  assert.match(a.out.join('\n'), /level 2/);
  assert.match(a.out.join('\n'), /Sunset and lavender mats/);
  const b = await capture(() => lvl.checkYogiLevel(u.id, now));
  assert.equal(b.r, 'none');
  assert.equal(b.out.length, 0);
  // ещё два дня → 3 практики → уровень 3
  meditate(u.id, 1);
  const later = meditate(u.id, 2);
  const c = await capture(() => lvl.runYogiLevelPass(later));
  assert.equal(c.r, 1);
  assert.match(c.out.join('\n'), /level 3/);
  assert.match(c.out.join('\n'), /Crop top/);
  assert.doesNotMatch(c.out.join('\n'), /Sunset/);
});

test('скачок через уровни — все награды; кнопка ведёт во вкладку «Йог»', async () => {
  const u = upsertTelegramUser({ id: 702, first_name: 'Jump' });
  setCanMessage(u.id, true);
  let now = 0;
  for (let d = 0; d < 6; d++) now = meditate(u.id, d); // 6 практик → уровень 4
  const a = await capture(() => lvl.checkYogiLevel(u.id, now));
  const text = a.out.join('\n');
  assert.match(text, /level 4/);
  for (const r of [/Sunset/, /Crop top/, /braid/]) assert.match(text, r);
  assert.match(text, /\[Open my yogi\]/);
});

test('старые пользователи: уровень запоминается без сообщения', async () => {
  const u = upsertTelegramUser({ id: 703, first_name: 'Old' });
  setCanMessage(u.id, true);
  const now = meditate(u.id, 0);
  db.update(users).set({ yogiLevelNotified: null }).where(eq(users.id, u.id)).run();
  assert.equal(lvl.initYogiLevels(now), 1);
  const a = await capture(() => lvl.checkYogiLevel(u.id, now));
  assert.equal(a.r, 'none');
  assert.equal(a.out.length, 0);
});

test('бот не может писать — уровень всё равно запоминается', async () => {
  const u = upsertTelegramUser({ id: 704, first_name: 'Mute' });
  setCanMessage(u.id, false);
  const now = meditate(u.id, 0);
  assert.equal(await lvl.checkYogiLevel(u.id, now), 'skipped');
  assert.equal(db.select().from(users).where(eq(users.id, u.id)).get()?.yogiLevelNotified, 2);
});
