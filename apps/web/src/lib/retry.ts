/** Retry async fn with exponential backoff. */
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
  const shouldRetry = opts.shouldRetry ?? ((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    return /network|timeout|429|rate.?limit|fetch failed|ECONNRESET|503|502/i.test(msg);
  });

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !shouldRetry(err)) throw err;
      opts.onRetry?.(attempt + 1, err);
      await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}
