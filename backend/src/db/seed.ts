/**
 * Демо-данные (на английском): направления, преподаватели, расписание на 14 дней и несколько асан.
 * Шаббат: в субботу занятий нет, в пятницу — только утро.
 * Запускается только на пустой базе: `pnpm --filter backend db:seed`.
 */
import { count, eq } from 'drizzle-orm';
import { config } from '../config.js';
import { addDays, todayLocal, weekday, zonedToUtc } from '../lib/time.js';
import { db, runMigrations, sqlite } from './client.js';
import { asanas, classes, locations, styles, teachers, users } from './schema.js';

runMigrations();

if ((db.select({ n: count() }).from(styles).get()?.n ?? 0) > 0) {
  console.log('Database already has data — seed skipped.');
  sqlite.close();
  process.exit(0);
}

const styleRows = db
  .insert(styles)
  .values([
    { slug: 'hatha', name: 'Hatha', color: '#7F8F5A', sortOrder: 1, description: 'A grounding, classic practice — steady postures, conscious breath and quiet attention. Welcoming for every level.' },
    { slug: 'vinyasa', name: 'Vinyasa Flow', color: '#C07A52', sortOrder: 2, description: 'Breath-led sequences that move like a moving meditation. Warming, energising and creative.' },
    { slug: 'yin', name: 'Yin', color: '#7C8EA3', sortOrder: 3, description: 'Long, supported holds that soften deep connective tissue and calm the nervous system.' },
    { slug: 'ashtanga', name: 'Ashtanga', color: '#B08D57', sortOrder: 4, description: 'A set series that builds heat, strength and focus. Best for practitioners with some experience.' },
    { slug: 'sound-bath', name: 'Sound Bath', color: '#9A86A8', sortOrder: 5, description: 'Lie back and let singing bowls and gongs wash over you. Deep rest for body and mind — no yoga experience needed.' },
  ])
  .returning()
  .all();

const teacherRows = db
  .insert(teachers)
  .values([
    { name: 'Noa Levi', bio: 'Hatha & Yin · 8 years of teaching' },
    { name: 'Daniel Cohen', bio: 'Vinyasa & Ashtanga · strong, playful flows' },
    { name: 'Maya Shapiro', bio: 'Yin & restorative practice' },
  ])
  .returning()
  .all();

const locationRows = db
  .insert(locations)
  .values([
    {
      name: 'Shanti Studio',
      address: 'Rothschild Blvd 22, Tel Aviv',
      notes: 'Second floor. Mats, blocks and blankets provided.',
    },
    {
      name: 'Gordon Beach',
      address: 'Gordon Beach, Tel Aviv',
      mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Gordon+Beach+Tel+Aviv',
      notes: 'Meet near Lifeguard Tower #4, bring your own mat and a towel.',
    },
    {
      name: 'HaYarkon Park',
      address: 'Yarkon Park, Tel Aviv',
      notes: 'On the big lawn by the Rowing Club. Bring your own mat.',
    },
  ])
  .returning()
  .all();
const [studioLoc, beachLoc, parkLoc] = locationRows.map((l) => l.id) as [number, number, number];

const S = Object.fromEntries(styleRows.map((s) => [s.slug, s.id])) as Record<string, number>;
const [anna, ilya, maria] = teacherRows.map((t) => t.id) as [number, number, number];

// Шаблон недели: день (0 = вс) → [время, направление, преподаватель, длительность, мест]
const week: Record<number, [string, string, number, number, number][]> = {
  0: [['07:00', 'vinyasa', ilya, 60, 14], ['19:30', 'hatha', anna, 75, 14], ['21:00', 'sound-bath', maria, 60, 20]],
  1: [['08:00', 'hatha', anna, 60, 12], ['19:00', 'vinyasa', ilya, 75, 14]],
  2: [['09:00', 'yin', maria, 75, 10], ['19:30', 'hatha', anna, 60, 12]],
  3: [['07:30', 'ashtanga', ilya, 90, 8], ['20:00', 'yin', maria, 75, 10], ['21:30', 'sound-bath', maria, 60, 20]],
  4: [['08:00', 'vinyasa', ilya, 60, 14], ['19:00', 'yin', maria, 90, 10]],
  5: [['08:30', 'vinyasa', ilya, 75, 16], ['10:30', 'yin', maria, 75, 10]],
};

const LEVELS: Record<string, 'all' | 'beginner' | 'intermediate' | 'advanced'> = {
  hatha: 'all',
  vinyasa: 'intermediate',
  yin: 'all',
  ashtanga: 'advanced',
  'sound-bath': 'all',
};

const today = todayLocal(config.STUDIO_TZ);
const now = Date.now();
const values: (typeof classes.$inferInsert)[] = [];

for (let i = 0; i < 14; i++) {
  const date = addDays(today, i);
  for (const [time, style, teacherId, durationMin, capacity] of week[weekday(date)] ?? []) {
    const startsAt = zonedToUtc(`${date}T${time}`, config.STUDIO_TZ);
    if (startsAt.getTime() <= now) continue;
    // Ранние классы — на пляже, Ashtanga — в парке, остальное — в студии
    const hour = Number(time.slice(0, 2));
    const locationId = style === 'ashtanga' ? parkLoc : hour < 9 ? beachLoc : studioLoc;
    values.push({
      styleId: S[style]!,
      teacherId,
      startsAt,
      durationMin,
      capacity,
      locationId,
      matsProvided: locationId === studioLoc,
      level: LEVELS[style] ?? null,
    });
  }
}

db.insert(classes).values(values).run();

const asanaRows = db
  .insert(asanas)
  .values([
    {
      nameEn: 'Downward-Facing Dog',
      nameSanskrit: 'Adho Mukha Svanasana',
      level: 'beginner',
      description: 'A full-body stretch and gentle inversion that lengthens the spine, opens the shoulders and wakes up the backs of the legs.',
      alignmentTips: [
        'Spread your fingers wide and press through the knuckles',
        'Lift your hips up and back — length in the spine before straight legs',
        'Bend your knees as much as you need',
        'Let your head hang freely between your upper arms',
      ].join('\n'),
    },
    {
      nameEn: 'Warrior II',
      nameSanskrit: 'Virabhadrasana II',
      level: 'beginner',
      description: 'A strong, open standing pose that builds stamina in the legs and steadiness in the mind.',
      alignmentTips: [
        'Front knee tracks over the second and third toes',
        'Back foot parallel to the back edge of the mat',
        'Shoulders soft, arms reaching long in both directions',
        'Gaze softly over the front fingertips',
      ].join('\n'),
    },
    {
      nameEn: 'Pigeon Pose',
      nameSanskrit: 'Eka Pada Rajakapotasana',
      level: 'intermediate',
      description: 'A deep hip opener that releases the outer hip and glutes — a favourite for long days at a desk.',
      alignmentTips: [
        'Keep the front foot flexed to protect the knee',
        'Square the hips — use a block under the front hip if it lifts',
        'Extend the back leg straight behind you',
        'Breathe into the sensation; never into sharp pain',
      ].join('\n'),
    },
  ])
  .returning()
  .all();

// Локальная разработка: dev-пользователь 2 — преподаватель Noa Levi (заголовок Authorization: dev 2).
if (config.devAuthBypass) {
  db.insert(users).values({ id: 2, firstName: 'Noa', lastName: 'Levi', username: 'noa_teaches', role: 'teacher' }).onConflictDoNothing().run();
  db.update(teachers).set({ telegramId: 2 }).where(eq(teachers.id, anna)).run();
}

console.log(
  `Seed done: ${styleRows.length} styles, ${teacherRows.length} teachers, ${locationRows.length} locations, ${values.length} classes, ${asanaRows.length} asanas.`,
);
sqlite.close();
