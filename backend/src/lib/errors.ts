import type { ApiErrorCode } from '@yoga/shared';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;

  constructor(statusCode: number, code: ApiErrorCode, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const notFound = (what = 'Не найдено') => new AppError(404, 'NOT_FOUND', what);
export const validation = (message: string) => new AppError(400, 'VALIDATION', message);
