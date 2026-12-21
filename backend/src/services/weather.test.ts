/** Погода: координаты из ссылки на карту, худший час занятия, закат, только улица и ближайшие 14 дней. */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-weather-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';

const w = await import('./weather.js');

test('coords come from Google Maps links, otherwise null', () => {
  assert.deepEqual(w.coordsFromMapsUrl('https://www.google.com/maps/place/Gordon+Beach/@32.0835,34.7676,17z'), { lat: 32.0835, lng: 34.7676 });
  assert.deepEqual(w.coordsFromMapsUrl('https://maps.google.com/?q=32.07,34.76'), { lat: 32.07, lng: 34.76 });
  assert.deepEqual(w.coordsFromMapsUrl('https://www.google.com/maps/search/?api=1&query=32.1%2C34.8'), { lat: 32.1, lng: 34.8 });
  assert.equal(w.coordsFromMapsUrl('https://maps.app.goo.gl/abc123'), null);
  assert.equal(w.coordsFromMapsUrl(null), null);
  assert.deepEqual(w.coordsOf({ mapsUrl: null }), w.DEFAULT_COORDS);
});

// 21.12.2026 в Тель-Авиве (UTC+2): часы 16:00–20:00 местного = 14:00–18:00 UTC
const H = (utcHour: number) => Date.UTC(2026, 11, 21, utcHour) / 1000;
const forecast = {
  time: [H(14), H(15), H(16), H(17), H(18)],
  temp: [21.4, 20.2, 19.1, 18.6, 18],
  wind: [10, 14, 22, 12, 8],
  rain: [0, 10, 70, 20, 0],
  code: [0, 2, 61, 3, 0],
  sunsets: [Date.UTC(2026, 11, 20, 14, 39) / 1000, Date.UTC(2026, 11, 21, 14, 40) / 1000],
};

test('weather for a class takes its worst hour and the sunset of its day', () => {
  // 16:00 местного, 90 минут → часы 16 и 17 местного
  const r = w.pickWeather(forecast, new Date(Date.UTC(2026, 11, 21, 14, 0)), 90);
  assert.deepEqual(r, { tempC: 21, windKmh: 14, rainPct: 10, code: 2, sunset: '16:40', bad: false });

  // 18:00 местного → дождь 70% — плохо
  const rainy = w.pickWeather(forecast, new Date(Date.UTC(2026, 11, 21, 16, 0)), 60);
  assert.equal(rainy?.rainPct, 70);
  assert.equal(rainy?.code, 61);
  assert.equal(rainy?.bad, true);

  // Начало не ровно в час — берём этот час
  assert.equal(w.pickWeather(forecast, new Date(Date.UTC(2026, 11, 21, 14, 30)), 15)?.tempC, 21);
  // Утреннее занятие — закат не показываем
  const morning = { ...forecast, time: [Date.UTC(2026, 11, 21, 5) / 1000], temp: [12], wind: [5], rain: [0], code: [0] };
  assert.equal(w.pickWeather(morning, new Date(Date.UTC(2026, 11, 21, 5, 30)), 60)?.sunset, null);
  // Вне прогноза
  assert.equal(w.pickWeather(forecast, new Date(Date.UTC(2026, 11, 22, 10)), 60), null);
});

test('only outdoor places, only cached and only the next 14 days', () => {
  const now = Date.UTC(2026, 11, 21, 8);
  const at = new Date(Date.UTC(2026, 11, 21, 14));
  const beach = { outdoor: true, mapsUrl: null };
  assert.equal(w.classWeather(beach, at, 60, now), null, 'nothing cached yet');

  w.primeWeather(w.DEFAULT_COORDS, forecast, now);
  assert.equal(w.classWeather(beach, at, 60, now)?.tempC, 21);
  assert.equal(w.classWeather({ outdoor: false, mapsUrl: null }, at, 60, now), null, 'indoor');
  assert.equal(w.classWeather(null, at, 60, now), null, 'no place');
  assert.equal(w.classWeather(beach, at, 60, now + 30 * 86_400_000), null, 'past class');
  assert.equal(w.classWeather(beach, at, 60, at.getTime() - 15 * 86_400_000), null, 'too far ahead');
  w.primeWeather(w.DEFAULT_COORDS, forecast, now - 13 * 3_600_000);
  assert.equal(w.classWeather(beach, at, 60, now), null, 'cache too old');
});
