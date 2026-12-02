export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const badRequest = (msg: string) => new HttpError(400, msg);
export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found`);

export function requireString(v: unknown, field: string, { min = 1, max = 200 } = {}): string {
  if (typeof v !== 'string' || v.trim().length < min) throw badRequest(`${field} is required`);
  const s = v.trim();
  if (s.length > max) throw badRequest(`${field} is too long`);
  return s;
}

export function optionalString(v: unknown, field: string, max = 200): string | null {
  if (v === undefined || v === null || v === '') return null;
  return requireString(v, field, { max });
}

/** Integer number of cents. */
export function requireCents(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || !Number.isInteger(v)) {
    throw badRequest(`${field} must be an integer number of cents`);
  }
  return v;
}

export function optionalCents(v: unknown, field: string): number | null {
  if (v === undefined || v === null) return null;
  return requireCents(v, field);
}

export function requireDate(v: unknown, field: string): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
    throw badRequest(`${field} must be a date (YYYY-MM-DD)`);
  }
  return v;
}

export function optionalDate(v: unknown, field: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  return requireDate(v, field);
}
