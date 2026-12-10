import { createHmac, timingSafeEqual } from 'node:crypto';

/** Поля user из initData (https://core.telegram.org/bots/webapps#webappuser). */
export interface TelegramInitUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
  allows_write_to_pm?: boolean;
  is_bot?: boolean;
}

export interface ValidatedInitData {
  user: TelegramInitUser;
  authDate: Date;
  queryId: string | null;
  startParam: string | null;
}

export class InitDataError extends Error {}

function secretKey(botToken: string): Buffer {
  return createHmac('sha256', 'WebAppData').update(botToken).digest();
}

function dataCheckString(params: URLSearchParams): string {
  return [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

/**
 * Проверка подписи Telegram.WebApp.initData (HMAC-SHA256).
 * Поле `signature` (Ed25519 для третьих сторон) входит в data-check-string, исключается только `hash`.
 */
export function validateInitData(
  raw: string,
  botToken: string,
  maxAgeSec: number,
  now: number = Date.now(),
): ValidatedInitData {
  const params = new URLSearchParams(raw);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) throw new InitDataError('initData: нет подписи');

  const expected = createHmac('sha256', secretKey(botToken)).update(dataCheckString(params)).digest();
  const given = Buffer.from(hash, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new InitDataError('initData: неверная подпись');
  }

  const authDateSec = Number(params.get('auth_date'));
  if (!Number.isFinite(authDateSec) || authDateSec <= 0) throw new InitDataError('initData: нет auth_date');
  if (now / 1000 - authDateSec > maxAgeSec) throw new InitDataError('initData: истёк срок действия');

  const userRaw = params.get('user');
  if (!userRaw) throw new InitDataError('initData: нет пользователя');
  let user: TelegramInitUser;
  try {
    user = JSON.parse(userRaw) as TelegramInitUser;
  } catch {
    throw new InitDataError('initData: повреждён user');
  }
  if (!Number.isSafeInteger(user.id) || typeof user.first_name !== 'string') {
    throw new InitDataError('initData: некорректный user');
  }
  if (user.is_bot) throw new InitDataError('initData: боты не допускаются');

  return {
    user,
    authDate: new Date(authDateSec * 1000),
    queryId: params.get('query_id'),
    startParam: params.get('start_param'),
  };
}

/** Подписать initData так же, как Telegram. Нужен для тестов и локальной отладки. */
export function signInitData(fields: Record<string, string>, botToken: string): string {
  const params = new URLSearchParams(fields);
  const hash = createHmac('sha256', secretKey(botToken)).update(dataCheckString(params)).digest('hex');
  params.set('hash', hash);
  return params.toString();
}
