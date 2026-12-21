/**
 * Личные сообщения пользователям: подтверждения, напоминания, отмены.
 * Тексты — в i18n/ (en — исходник, ru, he), в тоне премиальной студии.
 * Каждое сообщение уходит на языке получателя (userLang).
 */
import { feedbackCallback, feedbackTeacher } from '../services/feedback.js';
import type { ClassWeatherDto, TeacherApplicationDto } from '@yoga/shared';
import { eq } from 'drizzle-orm';
import { GrammyError, InlineKeyboard } from 'grammy';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, locations, styles, teachers, type Lang } from '../db/schema.js';
import { DATE_LOCALES, langLine, langTag, t, type Messages } from '../i18n/index.js';
import { formatHuman, formatTime } from '../lib/time.js';
import { classCounts, teacherToAlert, type Digest } from '../services/teacherAlerts.js';
import { classWeather } from '../services/weather.js';
import { teamManagerIds } from '../services/groupAdmins.js';
import { applicationCallback } from '../services/teacherApplications.js';
import { mapsHref } from '../services/locations.js';
import { reminderCallback } from '../services/reminderActions.js';
import { getUser, setCanMessage, userLang } from '../services/users.js';
import { getBot } from './instance.js';

/** sent — доставлено; blocked — бот не может писать этому человеку; failed — временная ошибка */
export type SendResult = 'sent' | 'blocked' | 'failed' | 'skipped';

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** web_app-кнопка — только для личных чатов. text — уже переведённая подпись (по умолчанию «Open Schedule» на языке lang). */
export const openAppKeyboard = (lang: Lang = 'en', text: string = t(lang).buttons.openSchedule) =>
  new InlineKeyboard().webApp(text, config.WEBAPP_URL);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Язык личных сообщений пользователю (выбранный в приложении или язык Telegram). */
export const langOfUser = (userId: number): Lang => userLang(getUser(userId));

/** Сообщение на языке получателя: текст + подпись web_app-кнопки или своя клавиатура. */
export type Compose = (m: Messages, lang: Lang) => { html: string; button?: string; keyboard?: InlineKeyboard };

export async function sendToUser(userId: number, compose: Compose): Promise<SendResult> {
  const user = getUser(userId);
  if (!user?.canMessage) return 'skipped';

  const lang = userLang(user);
  const { html, button, keyboard: custom } = compose(t(lang), lang);
  const keyboard = custom ?? openAppKeyboard(lang, button);

  const bot = getBot();
  if (!bot) {
    const buttons = keyboard.inline_keyboard.flat().map((b) => `[${b.text}]`).join(' ');
    console.info(`[dm → ${userId} (${lang})]\n${html}\n${buttons}\n`);
    return 'sent';
  }

  try {
    await bot.api.sendMessage(userId, html, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: keyboard,
    });
    return 'sent';
  } catch (err) {
    if (err instanceof GrammyError && (err.error_code === 403 || err.error_code === 400)) {
      // Пользователь заблокировал бота или ни разу его не запускал.
      setCanMessage(userId, false);
      return 'blocked';
    }
    console.error('sendMessage failed', err);
    return 'failed';
  }
}

export interface ClassInfo {
  name: string;
  teacher: string;
  startsAt: Date;
  durationMin: number;
  location: string | null;
  /** Ссылка на карту (есть у локаций из справочника) */
  mapsUrl?: string | null;
  address?: string | null;
  notes?: string | null;
  /** Языки, на которых ведётся занятие */
  languages?: Lang[] | null;
  /** Цена в ₪: 0 — бесплатно, null — не указана */
  price?: number | null;
  /** Как оплатить напрямую преподавателю */
  paymentNote?: string | null;
  deposit?: number | null;
  /** Прогноз для занятия под открытым небом */
  weather?: ClassWeatherDto | null;
}

export function loadClassInfo(classId: number): ClassInfo | undefined {
  const row = db
    .select({ c: classes, s: styles, t: teachers, l: locations })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .leftJoin(locations, eq(classes.locationId, locations.id))
    .where(eq(classes.id, classId))
    .get();
  if (!row) return undefined;
  return {
    name: row.c.title ?? row.s.name,
    teacher: row.t.name,
    startsAt: row.c.startsAt,
    durationMin: row.c.durationMin,
    location: row.l?.name ?? row.c.location,
    mapsUrl: row.l ? mapsHref(row.l) : null,
    address: row.l?.address ?? null,
    notes: row.l?.notes ?? null,
    languages: row.c.languages,
    price: row.c.price,
    paymentNote: row.t.paymentNote,
    deposit: row.c.deposit,
    weather: row.c.status === 'scheduled' ? classWeather(row.l, row.c.startsAt, row.c.durationMin) : null,
  };
}

const escapeAttr = (s: string) => escapeHtml(s).replace(/"/g, '&quot;');

/** «📍 Gordon Beach» — со ссылкой на Google Maps, если она есть. */
export function placeLine(info: Pick<ClassInfo, 'location' | 'mapsUrl'>): string | null {
  if (!info.location) return null;
  const name = escapeHtml(info.location);
  return info.mapsUrl ? `📍 <a href="${escapeAttr(info.mapsUrl)}">${name}</a>` : `📍 ${name}`;
}

/**
 * Блок занятия на языке lang. Языки занятия (если не только английский):
 * в личке — строка «🗣 English · Русский», в группе (compactLangs) — тег «· 🗣 EN/RU» в строке даты.
 */
export function classBlock(info: ClassInfo, lang: Lang = 'en', opts: { compactLangs?: boolean } = {}): string {
  const m = t(lang);
  const tag = opts.compactLangs ? langTag(info.languages) : null;
  const lines = [
    `<b>${escapeHtml(info.name)}</b>`,
    `🗓 ${escapeHtml(formatHuman(info.startsAt, config.STUDIO_TZ, DATE_LOCALES[lang]))} · ${m.block.duration(info.durationMin)}` +
      (tag ? ` · ${tag}` : ''),
    `🧘 ${m.block.withTeacher(escapeHtml(info.teacher))}`,
  ];
  const place = placeLine(info);
  if (place) lines.push(info.address ? `${place} · ${escapeHtml(info.address)}` : place);
  if (!opts.compactLangs) {
    const langs = langLine(info.languages);
    if (langs) lines.push(langs);
  }
  if (info.price != null) lines.push(m.block.price(info.price));
  if (info.notes) lines.push(`<i>${escapeHtml(info.notes)}</i>`);
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */

export async function notifyBookingConfirmed(bookingId: number): Promise<void> {
  const booking = db.select().from(bookings).where(eq(bookings.id, bookingId)).get();
  if (!booking) return;
  const info = loadClassInfo(booking.classId);
  if (!info) return;

  // Оплата напрямую преподавателю — реквизиты сразу в подтверждении (если не по абонементу и не бесплатно)
  const payNote = info.price !== 0 && !booking.membershipId && info.paymentNote ? escapeHtml(info.paymentNote) : null;
  const result = await sendToUser(booking.userId, (m, lang) => ({
    html:
      m.dm.bookingConfirmed(classBlock(info, lang), config.REMINDER_MINUTES_BEFORE) +
      (payNote ? m.dm.payTo(payNote, info.deposit ?? null) : ''),
    button: m.buttons.viewMyBookings,
  }));
  if (result === 'sent') {
    db.update(bookings).set({ confirmationSentAt: new Date() }).where(eq(bookings.id, bookingId)).run();
  }
}

export async function notifyBookingCancelled(userId: number, classId: number): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendToUser(userId, (m, lang) => ({
    html: m.dm.bookingCancelled(classBlock(info, lang)),
    button: m.buttons.findAnotherClass,
  }));
}

/**
 * Кнопки напоминания на языке lang. confirmed — ученик уже нажал «I'm coming»; askRelease — шаг «точно освободить место?».
 * Нажатия обрабатывает bot.ts (services/reminderActions.ts). Формат callback data не зависит от языка.
 */
export function reminderKeyboard(
  bookingId: number,
  state: { confirmed?: boolean; askRelease?: boolean } = {},
  lang: Lang = 'en',
): InlineKeyboard {
  const b = t(lang).buttons;
  const kb = new InlineKeyboard();
  if (state.askRelease) {
    kb.text(b.yesRelease, reminderCallback('yes', bookingId)).text(b.keepSpot, reminderCallback('keep', bookingId));
  } else if (state.confirmed) {
    kb.text(b.youreComing, reminderCallback('ok', bookingId)).text(b.cantMakeIt, reminderCallback('no', bookingId));
  } else {
    kb.text(b.imComing, reminderCallback('ok', bookingId)).text(b.cantMakeIt, reminderCallback('no', bookingId));
  }
  return kb.row().webApp(b.manageBooking, config.WEBAPP_URL);
}

export async function notifyReminder(userId: number, classId: number, bookingId?: number): Promise<SendResult> {
  const info = loadClassInfo(classId);
  if (!info) return 'skipped';
  const minutes = Math.max(1, Math.round((info.startsAt.getTime() - Date.now()) / 60_000));
  return sendToUser(userId, (m, lang) => ({
    html: m.dm.reminder(classBlock(info, lang) + weatherBlock(info, lang), minutes, !!bookingId),
    button: m.buttons.manageBooking,
    ...(bookingId ? { keyboard: reminderKeyboard(bookingId, {}, lang) } : {}),
  }));
}

/** «☀️ 24° · ветер 12 км/ч · дождь 10% · закат 16:45» + совет, что взять (только под открытым небом) */
export function weatherBlock(info: Pick<ClassInfo, 'weather'>, lang: Lang): string {
  const w = info.weather;
  if (!w) return '';
  const m = t(lang).weather;
  return `\n\n${m.line(w)}\n${w.bad ? m.bad : m.bring}`;
}

async function sendMany(userIds: number[], compose: Compose) {
  for (const id of userIds) {
    await sendToUser(id, compose);
    await sleep(40); // лимит Telegram ~30 сообщений/с
  }
}

export async function notifyClassCancelled(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  const row = db.select({ reason: classes.cancelReason }).from(classes).where(eq(classes.id, classId)).get();
  const reason = row?.reason ? `\n\n<i>${escapeHtml(row.reason)}</i>` : '';
  await sendMany(userIds, (m, lang) => ({
    html: m.dm.classCancelled(classBlock(info, lang), reason),
    button: m.buttons.findAnotherClass,
  }));
}

export async function notifyClassRescheduled(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendMany(userIds, (m, lang) => ({
    html: m.dm.classRescheduled(classBlock(info, lang)),
    button: m.buttons.manageBooking,
  }));
}

/** Занятие переехало в другое место (например, с пляжа в студию из-за погоды). */
export async function notifyClassMoved(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendMany(userIds, (m, lang) => ({
    html: m.dm.classMoved(classBlock(info, lang) + weatherBlock(info, lang)),
    button: m.buttons.manageBooking,
  }));
}

/** Лист ожидания: место освободилось и человек записан автоматически. */
export async function notifyWaitlistBooked(userId: number, classId: number): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendToUser(userId, (m, lang) => ({
    html: m.dm.waitlistBooked(classBlock(info, lang)),
    button: m.buttons.manageBooking,
  }));
}

/** Лист ожидания перед самым занятием: место свободно, записывается тот, кто успел. */
export async function notifySpotOpen(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendMany(userIds, (m, lang) => ({
    html: m.dm.spotOpen(classBlock(info, lang)),
    button: m.buttons.bookNow,
  }));
}

/** Подписчикам учителя: новое занятие (или серия — по первому занятию). */
export async function notifyFollowersNewClass(classId: number, userIds: number[], seriesCount = 1): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info || !userIds.length) return;
  const teacher = escapeHtml(info.teacher);
  await sendMany(userIds, (m, lang) => ({
    html: m.dm.followNewClass(teacher, classBlock(info, lang), seriesCount),
    button: m.buttons.bookNow,
  }));
}

/** Подписчикам учителя: он заменяет на занятии. */
export async function notifyFollowersSubstitute(classId: number, userIds: number[]): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info || !userIds.length) return;
  const teacher = escapeHtml(info.teacher);
  await sendMany(userIds, (m, lang) => ({
    html: m.dm.followSubstitute(teacher, classBlock(info, lang)),
    button: m.buttons.bookNow,
  }));
}

/** Приветствие нового преподавателя (после выдачи роли или инвайта). */
export async function notifyTeacherWelcome(userId: number): Promise<void> {
  await sendToUser(userId, (m) => ({
    html: m.dm.teacherWelcome(escapeHtml(config.STUDIO_NAME)),
    button: m.buttons.openTeacherStudio,
  }));
}

/** Ссылка в приложение сразу на вкладку (например, «studio»). */
export function appTabUrl(tab: string): string {
  const u = new URL(config.WEBAPP_URL);
  u.searchParams.set('tab', tab);
  return u.toString();
}

/** Текст заявки для админов (все поля экранированы). */
export function applicationHtml(a: TeacherApplicationDto, m: Messages): string {
  const profile = a.username ? `@${escapeHtml(a.username)}` : `<a href="tg://user?id=${a.userId}">Telegram</a>`;
  return m.dm.teacherApplication({
    name: escapeHtml(a.name),
    profile,
    styles: escapeHtml(a.styles),
    languages: langLine(a.languages)?.replace(/^🗣\s*/, '') ?? '—',
    about: escapeHtml(a.about),
    experience: a.experience ? escapeHtml(a.experience) : null,
  });
}

export function applicationKeyboard(id: number, lang: Lang): InlineKeyboard {
  const b = t(lang).buttons;
  return new InlineKeyboard()
    .text(b.approve, applicationCallback(true, id))
    .text(b.reject, applicationCallback(false, id))
    .row()
    .webApp(b.openApplications, appTabUrl('studio'));
}

/** Новая заявка «стать учителем»: всем админам студии и админам группы — с кнопками. Ученику — «заявка получена». */
export async function notifyTeacherApplication(a: TeacherApplicationDto): Promise<void> {
  await sendToUser(a.userId, (m) => ({ html: m.dm.applicationReceived(escapeHtml(config.STUDIO_NAME)) }));
  for (const id of await teamManagerIds()) {
    if (id === a.userId) continue;
    await sendToUser(id, (m, lang) => ({ html: applicationHtml(a, m), keyboard: applicationKeyboard(a.id, lang) }));
    await sleep(40);
  }
}

/** Ответ ученику: принят — приветствие учителя, отклонён — вежливое письмо. */
export async function notifyApplicationDecision(userId: number, approved: boolean): Promise<void> {
  if (approved) return notifyTeacherWelcome(userId);
  await sendToUser(userId, (m) => ({
    html: m.dm.applicationRejected(escapeHtml(config.STUDIO_NAME)),
    button: m.buttons.openSchedule,
  }));
}

/** Сообщение преподавателя записавшимся. Возвращает, скольким дошло. */
export async function notifyAttendeesMessage(classId: number, userIds: number[], sender: string, text: string): Promise<number> {
  const info = loadClassInfo(classId);
  if (!info) return 0;
  const senderHtml = escapeHtml(sender);
  const textHtml = escapeHtml(text);
  let sent = 0;
  for (const id of userIds) {
    const r = await sendToUser(id, (m, lang) => ({
      html: m.dm.teacherMessage(senderHtml, classBlock(info, lang), textHtml),
      button: m.buttons.manageBooking,
    }));
    if (r === 'sent') sent++;
    await sleep(40);
  }
  return sent;
}

/** Ученику: преподаватель отметил оплату. */
export async function notifyPaymentReceived(classId: number, userId: number): Promise<void> {
  const info = loadClassInfo(classId);
  if (!info) return;
  await sendToUser(userId, (m, lang) => ({
    html: m.dm.paymentReceived(escapeHtml(info.teacher), classBlock(info, lang)),
    button: m.buttons.manageBooking,
  }));
}

/** Mini App с параметром: ?startapp=class_<id> открывает занятие, ?tab=studio — Студию. */
const appUrl = (param: string) => `${config.WEBAPP_URL}${config.WEBAPP_URL.includes('?') ? '&' : '?'}${param}`;

const studentName = (u: { firstName: string; lastName: string | null; username: string | null }) =>
  escapeHtml([u.firstName, u.lastName].filter(Boolean).join(' ')) + (u.username ? ` (@${escapeHtml(u.username)})` : '');

/** Преподавателю: запись / отмена / место из очереди на его занятие (если включено в его настройках). */
export async function notifyTeacherBooking(classId: number, studentId: number, what: 'booked' | 'cancelled' | 'waitlist'): Promise<void> {
  const teacherUserId = teacherToAlert(classId, studentId);
  if (!teacherUserId) return;
  const info = loadClassInfo(classId);
  const student = getUser(studentId);
  if (!info || !student) return;
  const c = classCounts(classId);
  const name = studentName(student);
  await sendToUser(teacherUserId, (m, lang) => {
    const counts = m.dm.teacherCounts(c.booked, c.capacity, c.unpaid);
    const block = classBlock(info, lang, { compactLangs: true });
    const html =
      what === 'booked' ? m.dm.teacherBooked(name, block, counts)
      : what === 'cancelled' ? m.dm.teacherCancelled(name, block, counts)
      : m.dm.teacherFromWaitlist(name, block, counts);
    return { html, keyboard: new InlineKeyboard().webApp(m.buttons.whoIsComing, appUrl(`startapp=class_${classId}`)) };
  });
}

/** Вечерняя сводка на завтра. */
export async function notifyTeacherDigest(d: Digest): Promise<SendResult> {
  const people = d.items.reduce((s, i) => s + i.counts.booked, 0);
  return sendToUser(d.userId, (m) => ({
    html: m.dm.teacherDigest(
      d.items.map((i) => `<b>${escapeHtml(formatTime(i.startsAt, config.STUDIO_TZ))}</b> ${escapeHtml(i.name)} — ${m.dm.teacherCounts(i.counts.booked, i.counts.capacity, i.counts.unpaid).replace(/^👥 /, '')}`),
      d.items.length,
      people,
    ),
    keyboard: new InlineKeyboard().webApp(m.buttons.openTeacherStudio, appUrl('tab=studio')),
  }));
}

/* ---------------- отзыв после занятия ---------------- */

const MOOD_EMOJI = { good: '🙂', ok: '😐', bad: '🙁' } as const;
export const moodEmoji = (mood: keyof typeof MOOD_EMOJI | null) => (mood ? MOOD_EMOJI[mood] : '');

/** Вопрос «как прошло?» на следующий день: 🙂 😐 🙁 и «Не спрашивать». */
export async function notifyFeedbackAsk(userId: number, classId: number, bookingId: number): Promise<SendResult> {
  const info = loadClassInfo(classId);
  if (!info) return 'skipped';
  return sendToUser(userId, (m, lang) => ({
    html: m.feedback.ask(classBlock(info, lang, { compactLangs: true }), escapeHtml(info.teacher)),
    keyboard: new InlineKeyboard()
      .text('🙂', feedbackCallback('good', bookingId))
      .text('😐', feedbackCallback('ok', bookingId))
      .text('🙁', feedbackCallback('bad', bookingId))
      .row()
      .text(m.feedback.optOut, feedbackCallback('off', bookingId)),
  }));
}

/** Комментарий ученика — преподавателю в личку. */
export async function notifyTeacherFeedback(classId: number, studentId: number, mood: keyof typeof MOOD_EMOJI | null, comment: string): Promise<void> {
  const teacherUserId = feedbackTeacher(classId, studentId);
  if (!teacherUserId) return;
  const info = loadClassInfo(classId);
  const student = getUser(studentId);
  if (!info || !student) return;
  const when = formatTime(info.startsAt, config.STUDIO_TZ);
  await sendToUser(teacherUserId, (m) => ({
    html: m.feedback.teacherNote(studentName(student), moodEmoji(mood), `<b>${escapeHtml(info.name)}</b> ${when}`, escapeHtml(comment)),
    keyboard: new InlineKeyboard().webApp(m.buttons.whoIsComing, appUrl(`startapp=class_${classId}`)),
  }));
}
