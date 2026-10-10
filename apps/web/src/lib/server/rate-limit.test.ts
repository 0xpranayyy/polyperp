import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { memoryHit, rateLimited } = await import('./rate-limit');

describe('rate limit', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('allows up to the limit per window in memory, then resets', () => {
    const t = 1_000_000_020_000;
    for (let i = 0; i < 3; i++) expect(memoryHit('a', 3, 60_000, t)).toBe(false);
    expect(memoryHit('a', 3, 60_000, t)).toBe(true);
    expect(memoryHit('a', 3, 60_000, t + 60_000)).toBe(false);
    expect(memoryHit('b', 3, 60_000, t)).toBe(false);
  });

  it('uses Redis when configured', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example/');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 't');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([{ result: 41 }, { result: 1 }])));
    vi.stubGlobal('fetch', fetchMock);
    expect(await rateLimited('signer', 40)).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://redis.example/pipeline');
    expect(JSON.parse(String(init.body))[0][0]).toBe('INCR');
  });

  it('falls back to memory when Redis fails', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 't');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await rateLimited('fallback', 1)).toBe(false);
    expect(await rateLimited('fallback', 1)).toBe(true);
  });
});
