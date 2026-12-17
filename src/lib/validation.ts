// src/lib/validation.ts

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_PREFIX_REGEX = /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function isValidDateInput(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!ISO_DATE_PREFIX_REGEX.test(trimmed)) return false;
  return !Number.isNaN(Date.parse(trimmed));
}

export class TransactionHttpError extends Error {
  status: number;
  code: string;
  extra?: Record<string, any>;

  constructor(status: number, error: string, code: string, extra?: Record<string, any>) {
    super(error);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function handleRouteError(res: any, err: unknown, fallbackMessage = 'Terjadi kesalahan pada server.') {
  if (err instanceof TransactionHttpError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.extra || {}),
    });
  }
  console.error(fallbackMessage, err);
  return res.status(500).json({
    error: fallbackMessage,
    code: 'INTERNAL_SERVER_ERROR',
  });
}

export function isStaleTimestamp(
  actual: Date | string | null | undefined,
  expected: unknown
): boolean {
  if (expected === undefined || expected === null || expected === '') return false;
  const expectedMs = Date.parse(String(expected));
  if (Number.isNaN(expectedMs)) return false;
  const actualMs = actual instanceof Date ? actual.getTime() : Date.parse(String(actual || ''));
  if (Number.isNaN(actualMs)) return false;
  return Math.abs(actualMs - expectedMs) > 50;
}


