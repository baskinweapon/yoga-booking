/**
 * Демо-данные: направления, преподаватели и расписание на 14 дней вперёд.
 * Запускается только на пустой базе: `pnpm --filter backend db:seed`.
 */
import { count } from 'drizzle-orm';
import { config } from '../config.js';
import { addDays, todayLocal, weekday, zonedToUtc } from '../lib/time.js';
import { db, runMigrations, sqlite } from './client.js';
import { classes, styles, teachers } from './schema.js';

runMigrations();

if ((db.select({ n: count() }).from(styles).get()?.n ?? 0) > 0) {
  console.log('База уже содержит данные — сид пропущен.');
  sqlite.close();
  process.exit(0);
}

const styleRows = db
  .insert(styles)
  .values([
    { slug: 'hatha', name: 'Хатха-йога', color: '#7F8F5A', sortOrder: 1, description: 'Классическая практика: асаны, дыхание, внимание к телу. Подходит для любого уровня.' },
    { slug: 'vinyasa', name: 'Виньяса', color: '#C07A52', sortOrder: 2, description: 'Динамичные связки, синхронизированные с дыханием. Разогревает и даёт энергию.' },
    { slug: 'yin', name: 'Инь-йога', color: '#7C8EA3', sortOrder: 3, description: 'Долгие пассивные позы для глубокого расслабления и мягкой работы с суставами.' },
    { slug: 'ashtanga', name: 'Аштанга', color: '#B08D57', sortOrder: 4, description: 'Фиксированная последовательность, сила и выносливость. Для практикующих.' },
  ])
  .returning()
  .all();

const teacherRows = db
  .insert(teachers)
  .values([
    { name: 'Анна Соколова', bio: 'Хатха и инь-йога, 8 лет практики' },
    { name: 'Илья Орлов', bio: 'Виньяса и аштанга' },
    { name: 'Мария Лебедева', bio: 'Инь-йога и восстановительные практики' },
  ])
  .returning()
  .all();

const S = Object.fromEntries(styleRows.map((s) => [s.slug, s.id])) as Record<string, number>;
const [anna, ilya, maria] = teacherRows.map((t) => t.id) as [number, number, number];

// Шаблон недели: день (0 = вс) → [время, направление, преподаватель, длительность, мест]
const week: Record<number, [string, string, number, number, number][]> = {
  1: [['08:00', 'hatha', anna, 60, 12], ['19:00', 'vinyasa', ilya, 75, 14]],
  2: [['09:00', 'yin', maria, 75, 10], ['19:30', 'hatha', anna, 60, 12]],
  3: [['08:00', 'vinyasa', ilya, 60, 14], ['20:00', 'yin', maria, 75, 10]],
  4: [['07:30', 'ashtanga', ilya, 90, 8], ['19:00', 'hatha', anna, 60, 12]],
  5: [['08:00', 'vinyasa', ilya, 60, 14], ['18:30', 'yin', maria, 90, 10]],
  6: [['10:00', 'vinyasa', ilya, 75, 16], ['12:00', 'yin', maria, 75, 10]],
  0: [['11:00', 'hatha', anna, 75, 14], ['18:00', 'yin', maria, 75, 10]],
};

const today = todayLocal(config.STUDIO_TZ);
const now = Date.now();
const values: (typeof classes.$inferInsert)[] = [];

for (let i = 0; i < 14; i++) {
  const date = addDays(today, i);
  for (const [time, style, teacherId, durationMin, capacity] of week[weekday(date)] ?? []) {
    const startsAt = zonedToUtc(`${date}T${time}`, config.STUDIO_TZ);
    if (startsAt.getTime() <= now) continue;
    values.push({ styleId: S[style]!, teacherId, startsAt, durationMin, capacity, location: 'Зал «Тишина»' });
  }
}

db.insert(classes).values(values).run();
console.log(`Сид готов: ${styleRows.length} направления, ${teacherRows.length} преподавателя, ${values.length} занятий.`);
sqlite.close();
