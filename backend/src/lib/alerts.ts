/**
 * Тревоги админу в Telegram: ошибки в логах, падение и перезапуск, «сервер не отвечает».
 * Шлём напрямую через Bot API (fetch), а не через grammY — чтобы тревога дошла,
 * даже если сломан сам бот. Используется и сервером, и отдельным процессом-сторожем.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config } from '../config.js';

type Lang = 'en' | 'ru' | 'he';

const mins = (ms: number) => Math.max(1, Math.round(ms / 60_000));

const TEXT = {
  en: {
    error: (src: string, msg: string) => `⚠️ <b>Server error</b> · ${src}\n<code>${msg}</code>`,
    more: (n: number) => `\n+${n} similar in the last 10 min`,
    crashed: (reason: string) => `♻️ <b>The server crashed and restarted itself.</b>\nCause: <code>${reason}</code>`,
    unexpected: '♻️ <b>The server stopped unexpectedly and restarted itself</b> (out of memory, killed or frozen).',
    loop: (n: number) => `\n${n} restarts in the last 10 min — check the logs.`,
    restarting: (reason: string, ms: number) => `🔴 <b>The server is not responding</b> for ${mins(ms)} min (${reason}). Restarting…`,
    recovered: (ms: number) => `✅ <b>The server is back.</b> Downtime: ${mins(ms)} min.`,
    stuck: (n: number) => `🆘 <b>The server does not come back</b> after ${n} restarts in an hour. Needs a look: <code>pm2 logs yoga-backend</code>`,
    noResponse: 'no response',
    botDown: 'the bot gets no updates from Telegram',
    dbDown: 'database error',
  },
  ru: {
    error: (src: string, msg: string) => `⚠️ <b>Ошибка на сервере</b> · ${src}\n<code>${msg}</code>`,
    more: (n: number) => `\nи ещё ${n} похожих за 10 мин`,
    crashed: (reason: string) => `♻️ <b>Сервер упал и сам перезапустился.</b>\nПричина: <code>${reason}</code>`,
    unexpected: '♻️ <b>Сервер неожиданно остановился и сам перезапустился</b> (нехватка памяти, его остановили или он завис).',
    loop: (n: number) => `\n${n} перезапусков за 10 мин — посмотрите логи.`,
    restarting: (reason: string, ms: number) => `🔴 <b>Сервер не отвечает</b> уже ${mins(ms)} мин (${reason}). Перезапускаю…`,
    recovered: (ms: number) => `✅ <b>Сервер снова работает.</b> Простой: ${mins(ms)} мин.`,
    stuck: (n: number) => `🆘 <b>Сервер не поднимается</b> даже после ${n} перезапусков за час. Нужна помощь: <code>pm2 logs yoga-backend</code>`,
    noResponse: 'нет ответа',
    botDown: 'бот не получает сообщения от Telegram',
    dbDown: 'ошибка базы данных',
  },
  he: {
    error: (src: string, msg: string) => `⚠️ <b>שגיאה בשרת</b> · ${src}\n<code>${msg}</code>`,
    more: (n: number) => `\nועוד ${n} דומות ב־10 הדקות האחרונות`,
    crashed: (reason: string) => `♻️ <b>השרת קרס והופעל מחדש אוטומטית.</b>\nסיבה: <code>${reason}</code>`,
    unexpected: '♻️ <b>השרת נעצר באופן לא צפוי והופעל מחדש</b> (חוסר זיכרון, נעצר או נתקע).',
    loop: (n: number) => `\n${n} הפעלות מחדש ב־10 דקות — כדאי לבדוק את הלוגים.`,
    restarting: (reason: string, ms: number) => `🔴 <b>השרת לא מגיב</b> כבר ${mins(ms)} דק׳ (${reason}). מפעיל מחדש…`,
    recovered: (ms: number) => `✅ <b>השרת חזר לעבוד.</b> זמן השבתה: ${mins(ms)} דק׳.`,
    stuck: (n: number) => `🆘 <b>השרת לא עולה</b> גם אחרי ${n} הפעלות מחדש בשעה. צריך לבדוק: <code>pm2 logs yoga-backend</code>`,
    noResponse: 'אין תגובה',
    botDown: 'הבוט לא מקבל הודעות מטלגרם',
    dbDown: 'שגיאת מסד נתונים',
  },
} satisfies Record<Lang, unknown>;

export type AlertText = (typeof TEXT)['en'];

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Язык получателя: язык интерфейса админа, иначе английский. БД может быть недоступна — тогда en. */
async function langOf(chatId: number): Promise<Lang> {
  try {
    const { getUser, userLang } = await import('../services/users.js');
    return userLang(getUser(chatId));
  } catch {
    return 'en';
  }
}

const recipients = (): number[] => (config.ALERT_CHAT_ID ? [config.ALERT_CHAT_ID] : [...config.adminIds]);

const stamp = () =>
  new Intl.DateTimeFormat('en-GB', { timeZone: config.STUDIO_TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date());

/** Отправить тревогу всем получателям. Текст строится на языке каждого. Ошибки отправки не бросаем. */
export async function sendAlert(compose: (t: AlertText) => string): Promise<void> {
  await Promise.all(
    recipients().map(async (chatId) => {
      const text = `${compose(TEXT[await langOf(chatId)])}\n<i>${stamp()} · ${escapeHtml(config.STUDIO_NAME)}</i>`;
      if (!config.BOT_ENABLED) {
        console.log(`[alert → ${chatId}] ${text}`);
        return;
      }
      try {
        const res = await fetch(`https://api.telegram.org/bot${config.BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) console.warn(`alert to ${chatId} failed: HTTP ${res.status}`);
      } catch (err) {
        console.warn(`alert to ${chatId} failed:`, (err as Error).message);
      }
    }),
  );
}

/* ---------------- ограничение частоты ---------------- */

/** Одинаковые тревоги — не чаще раза в windowMs, всего — не больше maxPerHour в час. */
export class AlertThrottle {
  private last = new Map<string, { at: number; suppressed: number }>();
  private sent: number[] = [];

  constructor(
    private windowMs = 10 * 60_000,
    private maxPerHour = 20,
  ) {}

  /** send — отправлять ли; suppressed — сколько таких же пропустили с прошлой отправки */
  check(key: string, now = Date.now()): { send: boolean; suppressed: number } {
    const entry = this.last.get(key);
    if (entry && now - entry.at < this.windowMs) {
      entry.suppressed++;
      return { send: false, suppressed: 0 };
    }
    this.sent = this.sent.filter((t) => now - t < 3_600_000);
    if (this.sent.length >= this.maxPerHour) {
      if (entry) entry.suppressed++;
      return { send: false, suppressed: 0 };
    }
    this.sent.push(now);
    this.last.set(key, { at: now, suppressed: 0 });
    return { send: true, suppressed: entry?.suppressed ?? 0 };
  }
}

/* ---------------- ошибки в логах ---------------- */

const throttle = new AlertThrottle();

/** Первая строка сообщения + место в стеке, без лишнего. Цифры в ключе — заменены (id, время). */
function describe(err: unknown, msg?: string): { text: string; key: string } {
  const e = err instanceof Error ? err : null;
  const head = [msg, e ? `${e.name}: ${e.message}` : err && typeof err !== 'object' ? String(err) : null].filter(Boolean).join(' — ');
  const at = e?.stack
    ?.split('\n')
    .slice(1)
    .find((l) => l.includes('/src/') || l.includes('/dist/'))
    ?.trim()
    .replace(/^at\s+/, '');
  const text = (head || 'unknown error').slice(0, 600) + (at ? `\n${at.slice(0, 200)}` : '');
  return { text, key: head.replace(/\d+/g, '#').slice(0, 160) };
}

/** Ошибка из лога / бота / cron → тревога (с ограничением частоты). */
export function reportError(source: string, err: unknown, msg?: string): void {
  const { text, key } = describe(err, msg);
  const { send, suppressed } = throttle.check(`${source}|${key}`);
  if (!send) return;
  void sendAlert((t) => t.error(escapeHtml(source), escapeHtml(text)) + (suppressed ? t.more(suppressed) : ''));
}

/** Хук pino (Fastify logger): всё уровня error (50) и выше → reportError. */
export function onLogError(args: unknown[]): void {
  const [first, second] = args;
  if (first instanceof Error) return reportError('server', first, typeof second === 'string' ? second : undefined);
  if (first && typeof first === 'object') {
    const err = (first as { err?: unknown; error?: unknown }).err ?? (first as { error?: unknown }).error;
    return reportError('server', err, typeof second === 'string' ? second : undefined);
  }
  reportError('server', null, typeof first === 'string' ? first : undefined);
}

/* ---------------- падения и перезапуски ---------------- */

const stateDir = () => dirname(config.DATABASE_PATH);
const CRASH = () => join(stateDir(), '.crash.json');
const RUNNING = () => join(stateDir(), '.running');
const RESTARTS = () => join(stateDir(), '.restarts.json');

interface CrashNote {
  at: number;
  source: 'process' | 'watchdog';
  reason: string;
}

/** Записать причину падения — её прочитает следующий запуск. Синхронно: процесс сейчас завершится. */
export function noteCrash(source: CrashNote['source'], reason: string): void {
  try {
    mkdirSync(stateDir(), { recursive: true });
    writeFileSync(CRASH(), JSON.stringify({ at: Date.now(), source, reason: reason.slice(0, 600) } satisfies CrashNote));
  } catch {
    // диск недоступен — переживём
  }
}

/** Старт процесса: если прошлый запуск закончился не штатно — сообщить админу. Затем пометить «работаю». */
export async function reportStartup(now = Date.now()): Promise<'crash' | 'unexpected' | 'clean' | 'watchdog'> {
  let crash: CrashNote | null = null;
  try {
    if (existsSync(CRASH())) crash = JSON.parse(readFileSync(CRASH(), 'utf8')) as CrashNote;
  } catch {
    crash = null;
  }
  const wasRunning = existsSync(RUNNING());
  rmSync(CRASH(), { force: true });
  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(RUNNING(), String(process.pid));

  // сторож уже написал «не отвечает → перезапускаю» и напишет «снова работает»
  if (crash?.source === 'watchdog') return 'watchdog';
  if (!crash && !wasRunning) return 'clean';

  // защита от потока сообщений, если процесс падает в цикле: одна и та же причина — не чаще раза в 10 минут
  // (и ещё раз на 5-м перезапуске), новая причина — сразу
  const reason = crash?.reason;
  const key = (reason ?? 'unexpected').replace(/\d+/g, '#');
  let restarts: { at: number; key: string }[] = [];
  try {
    restarts = (JSON.parse(readFileSync(RESTARTS(), 'utf8')) as { at: number; key: string }[]).filter(
      (r) => now - r.at < 10 * 60_000,
    );
  } catch {
    restarts = [];
  }
  const quiet = restarts.some((r) => r.key === key);
  restarts.push({ at: now, key });
  writeFileSync(RESTARTS(), JSON.stringify(restarts));
  if (!quiet || restarts.length === 5) {
    await sendAlert(
      (t) => (reason ? t.crashed(escapeHtml(reason)) : t.unexpected) + (restarts.length > 1 ? t.loop(restarts.length) : ''),
    );
  }
  return crash ? 'crash' : 'unexpected';
}

/** Штатная остановка (деплой, pm2 restart) — следующий старт не считается падением. */
export function markCleanExit(): void {
  rmSync(RUNNING(), { force: true });
}

/** Необработанные ошибки: записать причину и выйти — PM2 сразу поднимет процесс заново. */
export function installCrashHandlers(log: { fatal: (o: object, m: string) => void }): void {
  const die = (kind: string) => (err: unknown) => {
    const e = err instanceof Error ? err : new Error(String(err));
    try {
      log.fatal({ err: e }, kind);
    } catch {
      console.error(kind, e);
    }
    noteCrash('process', describe(e, kind).text);
    process.exit(1);
  };
  process.on('uncaughtException', die('uncaughtException'));
  process.on('unhandledRejection', die('unhandledRejection'));
}

/** Для сторожа: тексты причин */
export const reasonText = (t: AlertText, r: 'noResponse' | 'botDown' | 'dbDown') => t[r];
