import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState, step } from './watchdogLogic.js';

const M = 60_000;

test('restarts after 3 failed checks, reports recovery with downtime', () => {
  const s = initialState(0, 90_000);
  assert.equal(step(s, true, 'noResponse', 2 * M).type, 'none');
  assert.equal(step(s, false, 'noResponse', 3 * M).type, 'none');
  assert.equal(step(s, false, 'noResponse', 4 * M).type, 'none');
  const a = step(s, false, 'botDown', 5 * M);
  assert.deepEqual(a, { type: 'restart', reason: 'botDown', downMs: 2 * M });
  // во время старта неудачи не считаются
  assert.equal(step(s, false, 'noResponse', 5.5 * M).type, 'none');
  assert.deepEqual(step(s, true, 'noResponse', 7 * M), { type: 'recovered', downMs: 4 * M });
  assert.equal(step(s, true, 'noResponse', 8 * M).type, 'none');
});

test('grace period at watchdog start and a single blip do not restart', () => {
  const s = initialState(0, 90_000);
  assert.equal(step(s, false, 'noResponse', 30_000).type, 'none');
  assert.equal(step(s, false, 'noResponse', 60_000).type, 'none');
  assert.equal(step(s, true, 'noResponse', 2 * M).type, 'none'); // не писали — и «снова работает» не нужно
  assert.equal(step(s, false, 'noResponse', 3 * M).type, 'none');
  assert.equal(step(s, true, 'noResponse', 4 * M).type, 'none');
});

test('at most 3 restarts per hour, then one "stuck" alert', () => {
  const s = initialState(0, 0);
  const o = { failsToRestart: 1, maxRestartsPerHour: 3, graceMs: 0 };
  const types = [1, 2, 3, 4, 5, 6].map((i) => step(s, false, 'noResponse', i * M, o).type);
  assert.deepEqual(types, ['restart', 'restart', 'restart', 'stuck', 'none', 'none']);
  // через час можно снова перезапускать
  assert.equal(step(s, false, 'noResponse', 62 * M, o).type, 'restart');
  assert.equal(step(s, true, 'noResponse', 63 * M, o).type, 'recovered');
});
