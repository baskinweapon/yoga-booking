import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InitDataError, signInitData, validateInitData } from './init-data.js';

const TOKEN = '123456:TEST-token';
const now = Date.UTC(2026, 11, 10, 12, 0, 0);
const authDate = String(Math.floor(now / 1000) - 60);
const user = JSON.stringify({ id: 42, first_name: 'Анна', username: 'anna', allows_write_to_pm: true });

const fields = { query_id: 'AAE', user, auth_date: authDate, signature: 'sig-xyz' };

test('валидные данные проходят', () => {
  const raw = signInitData(fields, TOKEN);
  const res = validateInitData(raw, TOKEN, 86_400, now);
  assert.equal(res.user.id, 42);
  assert.equal(res.user.first_name, 'Анна');
  assert.equal(res.queryId, 'AAE');
});

test('чужой токен — отказ', () => {
  const raw = signInitData(fields, TOKEN);
  assert.throws(() => validateInitData(raw, '999:other', 86_400, now), InitDataError);
});

test('подмена пользователя — отказ', () => {
  const raw = signInitData(fields, TOKEN);
  const tampered = new URLSearchParams(raw);
  tampered.set('user', JSON.stringify({ id: 1, first_name: 'Hacker' }));
  assert.throws(() => validateInitData(tampered.toString(), TOKEN, 86_400, now), /подпись/);
});

test('просроченные данные — отказ', () => {
  const raw = signInitData({ ...fields, auth_date: String(Math.floor(now / 1000) - 90_000) }, TOKEN);
  assert.throws(() => validateInitData(raw, TOKEN, 86_400, now), /срок/);
});

test('нет hash — отказ', () => {
  const raw = new URLSearchParams(fields).toString();
  assert.throws(() => validateInitData(raw, TOKEN, 86_400, now), /подписи/);
});
