/**
 * Погода для занятий под открытым небом (пляж, парк): бесплатный Open-Meteo, без ключа.
 *
 * Прогноз по каждой точке кешируется в памяти и обновляется фоном из cron (раз в час),
 * поэтому расписание никогда не ждёт внешний сервис: в ClassDto идёт то, что уже в кеше.
 * Координаты берутся из ссылки на карту локации (…/@32.08,34.76… или ?q=32.08,34.76),
 * иначе — центр Тель-Авива у моря (для одного города разница в прогнозе небольшая).
 */
import type { ClassWeatherDto } from '@yoga/shared';
import { and, eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { locations, type Location } from '../db/schema.js';
import { formatTime, utcToLocalDate } from '../lib/time.js';

export interface Coords {
  lat: number;
  lng: number;
}

/** Тель-Авив, набережная у пляжа Гордон */
export const DEFAULT_COORDS: Coords = { lat: 32.083, lng: 34.768 };

/** Прогноз дальше 14 дней неточный — не показываем */
const HORIZON_MS = 14 * 86_400_000;
const FRESH_MS = 60 * 60_000;
/** Старый кеш ещё годится, если Open-Meteo временно недоступен */
const STALE_MS = 12 * 60 * 60_000;

export interface Forecast {
  /** Часы, unix-секунды */
  time: number[];
  temp: number[];
  wind: number[];
  rain: number[];
  code: number[];
  /** Закаты по дням, unix-секунды */
  sunsets: number[];
}

const cache = new Map<string, { at: number; data: Forecast }>();
const keyOf = (c: Coords) => `${c.lat.toFixed(2)},${c.lng.toFixed(2)}`;

/** Координаты из ссылки Google Maps: «@lat,lng», «q=lat,lng», «query=lat,lng», «ll=lat,lng». */
export function coordsFromMapsUrl(url: string | null | undefined): Coords | null {
  if (!url) return null;
  let s = url;
  try {
    s = decodeURIComponent(url);
  } catch {
    /* оставляем как есть */
  }
  const m = s.match(/(?:@|[?&](?:q|query|ll|destination)=)(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export const coordsOf = (l: Pick<Location, 'mapsUrl'>): Coords => coordsFromMapsUrl(l.mapsUrl) ?? DEFAULT_COORDS;

/** WMO: дождь, ливень, гроза */
const RAINY = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
/** Насколько код «плохой»: гроза > дождь > туман/облака > ясно */
const severity = (code: number) => (code >= 95 ? 3 : RAINY(code) ? 2 : code >= 45 ? 1 : 0);

/**
 * Погода на время занятия: худший час в его пределах (максимум дождя и ветра),
 * температура — на начало. null, если занятие вне прогноза.
 */
export function pickWeather(f: Forecast, startsAt: Date, durationMin: number, tz = config.STUDIO_TZ): ClassWeatherDto | null {
  const start = Math.floor(startsAt.getTime() / 1000);
  const end = start + Math.max(1, durationMin) * 60;
  const hourStart = start - (start % 3600);
  const idx: number[] = [];
  f.time.forEach((t, i) => {
    if (t >= hourStart && t < end) idx.push(i);
  });
  if (!idx.length) return null;
  const first = idx[0]!;
  const rainPct = Math.max(...idx.map((i) => f.rain[i] ?? 0));
  const windKmh = Math.max(...idx.map((i) => f.wind[i] ?? 0));
  // самый «плохой» код за занятие: гроза > дождь > остальное
  const code = idx.map((i) => f.code[i] ?? 0).reduce((a, b) => (severity(b) > severity(a) || (severity(b) === severity(a) && b > a) ? b : a));
  const day = utcToLocalDate(startsAt, tz);
  const sunsetAt = f.sunsets.find((s) => utcToLocalDate(new Date(s * 1000), tz) === day);
  // закат интересен, только если занятие заканчивается ближе к вечеру (не раньше чем за 3 часа до него)
  const sunset = sunsetAt && end >= sunsetAt - 3 * 3600 ? sunsetAt : undefined;
  return {
    tempC: Math.round(f.temp[first] ?? 0),
    windKmh: Math.round(windKmh),
    rainPct: Math.round(rainPct),
    code,
    sunset: sunset ? formatTime(new Date(sunset * 1000), tz) : null,
    bad: code >= 95 || rainPct >= 60 || (RAINY(code) && rainPct >= 40) || windKmh >= 35,
  };
}

/** Погода из кеша (без сети). Только для мест под открытым небом и ближайших 14 дней. */
export function classWeather(
  l: Pick<Location, 'outdoor' | 'mapsUrl'> | null | undefined,
  startsAt: Date,
  durationMin: number,
  now = Date.now(),
): ClassWeatherDto | null {
  if (!l?.outdoor) return null;
  const t = startsAt.getTime();
  if (t + durationMin * 60_000 < now || t - now > HORIZON_MS) return null;
  const hit = cache.get(keyOf(coordsOf(l)));
  if (!hit || now - hit.at > STALE_MS) return null;
  return pickWeather(hit.data, startsAt, durationMin);
}

/** Для тестов */
export function primeWeather(c: Coords, data: Forecast, at = Date.now()) {
  cache.set(keyOf(c), { at, data });
}

async function fetchForecast(c: Coords): Promise<Forecast> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lng}` +
    `&hourly=temperature_2m,precipitation_probability,wind_speed_10m,weather_code` +
    `&daily=sunset&timeformat=unixtime&timezone=${encodeURIComponent(config.STUDIO_TZ)}&forecast_days=16`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const j = (await res.json()) as {
    hourly?: { time: number[]; temperature_2m: number[]; precipitation_probability: (number | null)[]; wind_speed_10m: number[]; weather_code: number[] };
    daily?: { sunset: number[] };
  };
  if (!j.hourly?.time?.length) throw new Error('Open-Meteo: empty forecast');
  return {
    time: j.hourly.time,
    temp: j.hourly.temperature_2m,
    wind: j.hourly.wind_speed_10m,
    rain: j.hourly.precipitation_probability.map((v) => v ?? 0),
    code: j.hourly.weather_code,
    sunsets: j.daily?.sunset ?? [],
  };
}

/** Обновить прогноз для всех активных мест под открытым небом (если кеш старше часа). */
export async function refreshWeather(now = Date.now()): Promise<number> {
  const rows = db
    .select({ mapsUrl: locations.mapsUrl })
    .from(locations)
    .where(and(eq(locations.outdoor, true), eq(locations.isActive, true)))
    .all();
  const points = new Map<string, Coords>();
  for (const r of rows) {
    const c = coordsOf(r);
    points.set(keyOf(c), c);
  }
  let updated = 0;
  for (const [key, c] of points) {
    const hit = cache.get(key);
    if (hit && now - hit.at < FRESH_MS) continue;
    cache.set(key, { at: now, data: await fetchForecast(c) });
    updated++;
  }
  return updated;
}
