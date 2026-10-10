import 'server-only';

/**
 * Fixed-window rate limit shared across server instances.
 *
 * With Upstash Redis configured (UPSTASH_REDIS_REST_URL / _TOKEN, or the
 * KV_REST_API_* names the Vercel integration sets) the counter lives in Redis,
 * so the limit holds no matter which serverless instance answers. Without it,
 * or if Redis does not answer quickly, each instance counts in memory — weaker,
 * but never unlimited.
 */
const memory = new Map<string, { window: number; count: number }>();
const REDIS_TIMEOUT_MS = 800;

function redisConfig(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL)?.trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)?.trim();
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export function memoryHit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const window = Math.floor(now / windowMs);
  const entry = memory.get(key);
  const count = entry && entry.window === window ? entry.count + 1 : 1;
  memory.set(key, { window, count });
  if (memory.size > 10_000) {
    for (const [k, v] of memory) if (v.window < window) memory.delete(k);
  }
  return count > limit;
}

/** Records one request for `key`; returns true when it is over `limit` in the current window. */
export async function rateLimited(key: string, limit: number, windowMs = 60_000, now = Date.now()): Promise<boolean> {
  const redis = redisConfig();
  if (!redis) return memoryHit(key, limit, windowMs, now);
  const window = Math.floor(now / windowMs);
  const redisKey = `rl:${key}:${window}`;
  try {
    const res = await fetch(`${redis.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${redis.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([['INCR', redisKey], ['PEXPIRE', redisKey, String(windowMs * 2)]]),
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`redis ${res.status}`);
    const [incr] = (await res.json()) as { result?: number; error?: string }[];
    if (typeof incr?.result !== 'number') throw new Error(incr?.error ?? 'bad reply');
    return incr.result > limit;
  } catch {
    return memoryHit(key, limit, windowMs, now);
  }
}
