/**
 * Integer minor-unit (paise) currency and validation helpers for commercial accounting.
 * 1 INR = 100 paise. All financial arithmetic runs in integer paise to avoid floating-point drift.
 */

export const SUPPORTED_CURRENCY = 'INR' as const;
export type SupportedCurrency = typeof SUPPORTED_CURRENCY;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function assertValidCurrency(currency?: string): SupportedCurrency {
  if (currency !== undefined && currency !== SUPPORTED_CURRENCY) {
    throw new Error(`Unsupported currency "${currency}". Only INR is supported.`);
  }
  return SUPPORTED_CURRENCY;
}

export function assertFiniteNumber(value: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a valid finite number.`);
  }
  return value;
}

export function assertNonNegativeInteger(value: number, label: string): number {
  assertFiniteNumber(value, label);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be zero or a positive whole number.`);
  }
  return value;
}

export function assertPositiveInteger(value: number, label: string): number {
  assertFiniteNumber(value, label);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${label} must be a whole number of at least 1.`);
  }
  return value;
}

export function inrToPaise(amountInr: number, label = 'Amount'): number {
  assertFiniteNumber(amountInr, label);
  return Math.round(amountInr * 100);
}

export function assertNonNegativePaise(amountInr: number, label = 'Amount'): number {
  const paise = inrToPaise(amountInr, label);
  if (paise < 0) {
    throw new Error(`${label} cannot be negative.`);
  }
  return paise;
}

export function assertPositivePaise(amountInr: number, label = 'Amount'): number {
  const paise = inrToPaise(amountInr, label);
  if (paise <= 0) {
    throw new Error(`${label} must be greater than zero.`);
  }
  return paise;
}

export function paiseToInr(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function assertValidIsoDate(dateStr: string, label: string): string {
  const trimmed = dateStr.trim();
  if (!isValidIsoDate(trimmed)) {
    throw new Error(`${label} must be a valid YYYY-MM-DD date.`);
  }
  return trimmed;
}

export function isValidEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length <= 254 && EMAIL_RE.test(trimmed);
}

export function assertValidEmailAddress(email: string, label = 'Email address'): string {
  const trimmed = email.trim().toLowerCase();
  if (!isValidEmailAddress(trimmed)) {
    throw new Error(`Enter a valid ${label.toLowerCase()}.`);
  }
  return trimmed;
}
