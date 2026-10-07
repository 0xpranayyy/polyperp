'use client';

/**
 * Global rate-limit gate.
 *
 * The app polls several endpoints from several components at once. When the
 * exchange starts returning 429 the old behaviour made it worse in two ways:
 * the retry wrapper treated 429 as transient and fired up to three more
 * requests per failure, and every independent poller carried on at its usual
 * interval. The result was a feedback loop that kept the account throttled, and
 * while throttled an order placement gets a 429 body the SDK cannot parse —
 * surfacing as "unexpected response" rather than "you are rate limited".
 *
 * This records when a 429 was last seen and tells callers to stand down until
 * the cooldown passes. Nothing here retries; it only suppresses.
 */

/** Default pause when the response carries no Retry-After. */
const DEFAULT_COOLDOWN_MS = 30_000;
const MAX_COOLDOWN_MS = 120_000;

let blockedUntil = 0;
const listeners = new Set<(blocked: boolean) => void>();

function notify() {
  const blocked = isRateLimited();
  for (const l of listeners) {
    try { l(blocked); } catch { /* a listener must not break the gate */ }
  }
}

export function isRateLimited(): boolean {
  return Date.now() < blockedUntil;
}

/** Milliseconds until requests may resume; 0 when not limited. */
export function rateLimitWaitMs(): number {
  return Math.max(0, blockedUntil - Date.now());
}

/**
 * Record that the exchange rate-limited us. `retryAfterSeconds` comes from the
 * Retry-After header when present. Repeated hits extend the pause rather than
 * resetting it, so a burst does not shorten the cooldown.
 */
export function noteRateLimited(retryAfterSeconds?: number): void {
  const wait = retryAfterSeconds != null && Number.isFinite(retryAfterSeconds)
    ? Math.min(retryAfterSeconds * 1000, MAX_COOLDOWN_MS)
    : DEFAULT_COOLDOWN_MS;
  blockedUntil = Math.max(blockedUntil, Date.now() + wait);
  notify();
}

export function clearRateLimit(): void {
  blockedUntil = 0;
  notify();
}

export function onRateLimitChange(listener: (blocked: boolean) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** True when an error is the exchange telling us to slow down. */
export function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (/\b429\b|too many requests|rate.?limit/i.test(msg)) return true;
  const status = (err as { status?: number; response?: { status?: number } })?.status
    ?? (err as { response?: { status?: number } })?.response?.status;
  return status === 429;
}

/** Retry-After in seconds, when the error carries one. */
export function retryAfterSeconds(err: unknown): number | undefined {
  const res = (err as { response?: { headers?: { get?: (k: string) => string | null } } })?.response;
  const raw = res?.headers?.get?.('retry-after');
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Wrap a polled read so it is skipped entirely while throttled, and so a 429
 * from it opens the cooldown for everything else.
 */
export async function guarded<T>(fn: () => Promise<T>): Promise<T | undefined> {
  if (isRateLimited()) return undefined;
  try {
    return await fn();
  } catch (err) {
    if (isRateLimitError(err)) {
      noteRateLimited(retryAfterSeconds(err));
      return undefined;
    }
    throw err;
  }
}
