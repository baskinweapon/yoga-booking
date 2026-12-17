import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const dir = mkdtempSync(join(tmpdir(), 'yoga-alerts-'));
Object.assign(process.env, {
  NODE_ENV: 'test',
  BOT_TOKEN: 'test',
  BOT_ENABLED: 'false',
  WEBAPP_URL: 'https://example.com',
  DATABASE_PATH: join(dir, 'yoga.db'),
  ADMIN_IDS: '1',
});
const { AlertThrottle, noteCrash, reportStartup, markCleanExit } = await import('./alerts.js');

test('throttle: same alert once per 10 min with a count of skipped, hourly cap', () => {
  const th = new AlertThrottle(10 * 60_000, 3);
  assert.deepEqual(th.check('a', 0), { send: true, suppressed: 0 });
  assert.equal(th.check('a', 60_000).send, false);
  assert.equal(th.check('a', 120_000).send, false);
  assert.deepEqual(th.check('a', 11 * 60_000), { send: true, suppressed: 2 });
  assert.equal(th.check('b', 11 * 60_000).send, true);
  assert.equal(th.check('c', 11 * 60_000).send, false); // 3 в час — лимит
  assert.equal(th.check('c', 75 * 60_000).send, true);
});

test('startup report: clean → crash → unexpected kill → watchdog restart', async () => {
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => void logs.push(a.join(' '));
  try {
    const t0 = Date.now();
    assert.equal(await reportStartup(t0), 'clean');
    markCleanExit();
    assert.equal(await reportStartup(t0 + 1000), 'clean');
    // упал с ошибкой
    noteCrash('process', 'TypeError: boom');
    assert.equal(await reportStartup(t0 + 2000), 'crash');
    assert.match(logs.at(-1)!, /crashed and restarted|boom/);
    // убит без следа (kill -9 / OOM) — процесс «работал», но штатно не вышел: новая причина — сообщаем
    assert.equal(await reportStartup(t0 + 3000), 'unexpected');
    assert.match(logs.at(-1)!, /unexpectedly|неожиданно/);
    // та же причина второй раз за 10 мин — тихо
    const before = logs.length;
    assert.equal(await reportStartup(t0 + 4000), 'unexpected');
    assert.equal(logs.length, before, 'same reason within 10 min is not re-alerted');
    // через 15 минут — снова сообщаем
    assert.equal(await reportStartup(t0 + 15 * 60_000), 'unexpected');
    assert.equal(logs.length, before + 1);
    // другая причина в те же 10 минут — сообщаем сразу
    noteCrash('process', 'RangeError: other');
    assert.equal(await reportStartup(t0 + 15 * 60_000 + 1000), 'crash');
    assert.equal(logs.length, before + 2);
    // перезапуск сторожем — сторож сам пишет админу
    noteCrash('watchdog', 'noResponse');
    assert.equal(await reportStartup(t0 + 16 * 60_000), 'watchdog');
    assert.equal(logs.length, before + 2);
  } finally {
    console.log = orig;
  }
});

test('error in the log → one alert, repeats are counted', async () => {
  const { onLogError } = await import('./alerts.js');
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => void logs.push(a.join(' '));
  try {
    onLogError([{ err: new Error('SQLITE_BUSY: database is locked') }, 'booking failed']);
    onLogError([{ err: new Error('SQLITE_BUSY: database is locked') }, 'booking failed']);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(logs.length, 1);
    assert.match(logs[0]!, /booking failed — Error: SQLITE_BUSY/);
  } finally {
    console.log = orig;
  }
});
