import { isRateLimitError, noteRateLimited, retryAfterSeconds } from '@/lib/rate-limit';

/**
 * Retry helpers.
 *
 * The critical distinction is between requests that are safe to re-issue and
 * requests that carry a signature.
 *
 * Docs (/perps/errors#transient-overload-503): a `503` does NOT prove the
 * request did not execute — a load-shed rejection happens before dispatch, but
 * an engine response timeout can happen after the request was admitted.
 *
 *   - Reads and idempotent state updates (setting leverage): retry with backoff.
 *   - Signed balance changes (withdrawals, deposits, isolated-margin
 *     adjustments, internal transfers): resend ONLY the exact original signed
 *     request. Never generate a new signature, salt or timestamp.
 *
 * Calling an SDK method again produces a freshly signed request, so wrapping a
 * signed mutation in `withRetry` is a double-apply hazard — for
 * `PATCH /v1/trade/margin` in particular, `amt` is a signed delta rather than a
 * replacement balance, so a re-signed retry applies the delta twice.
 */

/*
  429 is deliberately NOT here. Retrying a rate-limit is self-defeating: each
  failure fired up to three more requests, which kept the account throttled for
  longer. Rate limits are handled by the cooldown in lib/rate-limit.ts, which
  suppresses polling instead of repeating it.
*/
const TRANSIENT = /network|timeout|fetch failed|ECONNRESET|503|502/i;

export function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (isRateLimitError(err)) {
    // Open the global cooldown so every other poller stands down too.
    noteRateLimited(retryAfterSeconds(err));
    return false;
  }
  return TRANSIENT.test(msg);
}

/** Honour `Retry-After` (whole seconds) when the error carries one. */
function retryAfterMs(err: unknown): number | null {
  const res = (err as { response?: { headers?: { get?: (k: string) => string | null } } })?.response;
  const raw = res?.headers?.get?.('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}

/**
 * Retry an idempotent operation with exponential backoff.
 *
 * Only for reads and idempotent updates. For anything that moves funds, use
 * {@link runSignedOnce}.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: {
    retries?: number;
    baseDelayMs?: number;
    onRetry?: (attempt: number, err: unknown) => void;
    shouldRetry?: (err: unknown) => boolean;
  } = {},
): Promise<T> {
  const retries = opts.retries ?? 3;
  const baseDelayMs = opts.baseDelayMs ?? 1000;
  const shouldRetry = opts.shouldRetry ?? isTransientError;

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !shouldRetry(err)) throw err;
      opts.onRetry?.(attempt + 1, err);
      const delay = retryAfterMs(err) ?? baseDelayMs * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

export class IndeterminateResultError extends Error {
  readonly indeterminate = true;
  constructor(readonly operation: string, readonly cause: unknown) {
    super(
      `${operation} may or may not have been applied — the exchange did not return a result. `
      + 'Check your balance and recent activity before trying again.',
    );
    this.name = 'IndeterminateResultError';
  }
}

/**
 * Run a signed, funds-moving operation EXACTLY once.
 *
 * On a transient failure the outcome is unknown, so this surfaces an
 * {@link IndeterminateResultError} instead of retrying. Re-running `fn` would
 * sign a second, distinct request that the exchange may apply in addition to
 * the first.
 *
 * Recovery is reconciliation, not retry: read back the account state and let
 * the user decide.
 */
export async function runSignedOnce<T>(operation: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isTransientError(err)) throw new IndeterminateResultError(operation, err);
    throw err;
  }
}
