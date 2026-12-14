import type { ApiErrorBody, ApiErrorCode } from '@yoga/shared';
import { common } from '../i18n/common';
import { translate } from '../i18n/core';
import { isTelegram, WebApp } from '../lib/telegram';

/** Текст ошибки на языке интерфейса, если код знаком; иначе — текст сервера. */
function localized(code: string, fallback: string): string {
  const key = `err_${code}`;
  return key in common.en ? translate(common, key as keyof typeof common.en) : fallback;
}

export const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export class ApiError extends Error {
  readonly code: ApiErrorCode | 'NETWORK';
  readonly status: number;

  constructor(status: number, code: ApiErrorCode | 'NETWORK', message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Каждый запрос подписан: `Authorization: tma <Telegram.WebApp.initData>`.
 * Бэкенд проверяет HMAC-подпись initData токеном бота — подделать пользователя нельзя.
 */
function authorization(): string | null {
  if (isTelegram) return `tma ${WebApp.initData}`;
  // Только при `vite dev`: работа в обычном браузере без Telegram (бэкенд с DEV_AUTH_BYPASS=true).
  if (import.meta.env.DEV) return `dev ${import.meta.env.VITE_DEV_USER_ID ?? '1'}`;
  return null;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** JSON-тело или FormData (загрузка фото). */
export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const auth = authorization();
  if (auth) headers.Authorization = auth;

  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    payload = body; // Content-Type с boundary выставит браузер
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, { method, headers, body: payload });
  } catch {
    throw new ApiError(0, 'NETWORK', localized('NETWORK', "Can't reach the studio right now."));
  }

  const data: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = data as Partial<ApiErrorBody> | null;
    const code = err?.code ?? 'INTERNAL';
    throw new ApiError(res.status, code, localized(code, err?.message ?? translate(common, 'somethingWrong')));
  }
  return data as T;
}
