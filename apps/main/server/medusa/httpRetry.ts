/**
 * M08 Cold-Start Resilience & Safe Idempotent Retry Helper for Medusa Cloud Run.
 *
 * Cloud Run instances scaled to zero can take ~25-35s to cold-start.
 * Rules enforced centrally:
 *  - Idempotent GET requests use a cold-start-aware timeout and at most ONE
 *    bounded retry on transient network/abort/502/503/504/429 responses.
 *  - Non-idempotent mutations (POST, PATCH, PUT, DELETE) are NEVER retried
 *    automatically to avoid duplicating orders, carts, customers, products, or
 *    payments; they receive a single generous cold-start timeout budget instead.
 */

const DEFAULT_READ_TIMEOUT_MS = 22_000;
const DEFAULT_WRITE_TIMEOUT_MS = 35_000;
const DEFAULT_RETRY_DELAY_MS = 750;
const MIN_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 60_000;

const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);

function parseBoundedTimeout(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, Math.round(parsed)));
}

export function resolveMedusaReadTimeoutMs(): number {
  return parseBoundedTimeout(process.env.MEDUSA_READ_TIMEOUT_MS, DEFAULT_READ_TIMEOUT_MS);
}

export function resolveMedusaWriteTimeoutMs(): number {
  return parseBoundedTimeout(process.env.MEDUSA_WRITE_TIMEOUT_MS, DEFAULT_WRITE_TIMEOUT_MS);
}

export function isRetryableMedusaMethod(method: string | undefined): boolean {
  return (method || 'GET').toUpperCase() === 'GET';
}

function isRetryableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return true;
  const name = (err as { name?: string }).name;
  if (name === 'AbortError' || name === 'TimeoutError' || name === 'TypeError') {
    return true;
  }
  const code = (err as { code?: string }).code;
  return Boolean(
    code &&
      ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT'].includes(
        code,
      ),
  );
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface MedusaFetchOptions {
  /** Override per-attempt timeout in milliseconds (primarily for tests). */
  timeoutMs?: number;
  /** Override max retries for idempotent GET requests (clamped to [0, 2]). */
  maxGetRetries?: number;
  /** Override delay between retries in milliseconds (primarily for tests). */
  retryDelayMs?: number;
}

export async function fetchMedusaWithColdStartHandling(
  url: string,
  init: RequestInit,
  options?: MedusaFetchOptions,
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const canRetry = isRetryableMedusaMethod(method);
  const timeoutMs =
    options?.timeoutMs ?? (canRetry ? resolveMedusaReadTimeoutMs() : resolveMedusaWriteTimeoutMs());
  const maxRetries = canRetry
    ? Math.max(0, Math.min(2, options?.maxGetRetries ?? 1))
    : 0;
  const baseRetryDelayMs =
    options?.retryDelayMs !== undefined ? Math.max(0, options.retryDelayMs) : DEFAULT_RETRY_DELAY_MS;

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...init,
        method,
        redirect: 'error',
        signal: controller.signal,
      });

      if (canRetry && attempt < maxRetries && RETRYABLE_HTTP_STATUSES.has(response.status)) {
        // Drain body cleanly before retrying so sockets can be reused.
        try {
          await response.arrayBuffer();
        } catch {
          // Ignore body drain errors on transient upstream failures.
        }
        await sleep(baseRetryDelayMs * (attempt + 1));
        continue;
      }

      return response;
    } catch (err) {
      lastError = err;
      if (canRetry && attempt < maxRetries && isRetryableError(err)) {
        await sleep(baseRetryDelayMs * (attempt + 1));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error('Medusa upstream request failed.');
}
