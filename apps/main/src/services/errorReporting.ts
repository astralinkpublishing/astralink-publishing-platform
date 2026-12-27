/**
 * Centralized error reporting with automatic sensitive-data redaction.
 * Never logs raw passwords, bank accounts, UPI IDs, signatures, or access tokens.
 */

const SENSITIVE_KEY_PATTERN =
  /(pass|password|token|secret|signature|bank|accountNumber|ifsc|upi|govtId|aadhaar|pan|authorization|cookie)/i;

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_PATTERN = /\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g;

export interface ErrorReportContext {
  module: string;
  action: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}

export interface RedactedErrorEvent {
  timestamp: string;
  module: string;
  action: string;
  entityId?: string;
  message: string;
  metadata?: Record<string, unknown>;
}

type ExternalErrorSink = (event: RedactedErrorEvent) => void;
let externalSink: ExternalErrorSink | null = null;

export function registerErrorMonitoringSink(sink: ExternalErrorSink | null): void {
  externalSink = sink;
}

export function redactSensitiveString(input: string): string {
  return input
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(PHONE_PATTERN, '[REDACTED_PHONE]')
    .replace(/data:image\/[a-zA-Z+]+;base64,[A-Za-z0-9+/=]+/g, '[REDACTED_IMAGE_DATA]');
}

export function redactSensitiveObject(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return redactSensitiveString(value).slice(0, 500);
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactSensitiveObject(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = redactSensitiveObject(val, depth + 1);
    }
  }
  return out;
}

export function reportAppError(error: unknown, context: ErrorReportContext): RedactedErrorEvent {
  const rawMessage =
    error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error';

  const event: RedactedErrorEvent = {
    timestamp: new Date().toISOString(),
    module: context.module,
    action: context.action,
    ...(context.entityId ? { entityId: context.entityId } : {}),
    message: redactSensitiveString(rawMessage).slice(0, 500),
    ...(context.metadata
      ? { metadata: redactSensitiveObject(context.metadata) as Record<string, unknown> }
      : {}),
  };

  console.error(`[Astralink:${event.module}:${event.action}]`, event.message);

  if (externalSink) {
    try {
      externalSink(event);
    } catch {
      // Never allow monitoring sink errors to break application UX
    }
  }

  return event;
}
