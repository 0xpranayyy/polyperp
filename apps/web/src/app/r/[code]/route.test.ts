import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mock = vi.hoisted(() => ({
  db: vi.fn(),
  resolve: vi.fn(),
  increment: vi.fn(),
  rate: vi.fn(),
  makeCookie: vi.fn(),
  readCookie: vi.fn(),
  visitor: vi.fn(),
}));

vi.mock('@/lib/server/kol-attribution', () => ({
  KOL_COOKIE: 'px_kol',
  KOL_INVITATION_COOKIE: 'px_kol_context',
  makeKolCookie: mock.makeCookie,
  readKolCookie: mock.readCookie,
  resolveKolLink: mock.resolve,
  incrementKolClick: mock.increment,
  safeKolDestination: (path: string) => path.startsWith('/') && !path.startsWith('//') ? path : '/markets',
}));
vi.mock('@/lib/server/rate-limit', () => ({ rateLimited: mock.rate }));
vi.mock('@/lib/server/affiliates/visitors', () => ({ VISITOR_COOKIE: 'px_visitor', recordVisitor: mock.visitor }));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsDb: mock.db }));

import { GET } from './route';

beforeEach(() => {
  vi.clearAllMocks();
  process.env.DATABASE_URL = 'postgres://test';
  process.env.AFFILIATES_ENABLED = 'false';
  mock.db.mockResolvedValue({ query: vi.fn().mockResolvedValue([]) });
  mock.resolve.mockResolvedValue(null);
  mock.increment.mockResolvedValue(undefined);
  mock.rate.mockResolvedValue(false);
  mock.makeCookie.mockReturnValue('signed-cookie');
  mock.readCookie.mockReturnValue(null);
});

describe('KOL invite redirect', () => {
  it('rejects malformed slugs without querying the database', async () => {
    const response = await GET(new NextRequest('https://perpsx.test/r/bad%2Fslug'), { params: Promise.resolve({ code: 'bad/slug' }) });
    expect(response.headers.get('location')).toContain('status=invalid');
    expect(mock.db).not.toHaveBeenCalled();
  });

  it('distinguishes a valid but paused link from an invalid code', async () => {
    mock.db.mockResolvedValue({ query: vi.fn().mockResolvedValue([{ eligible: false }]) });
    const response = await GET(new NextRequest('https://perpsx.test/r/creator-link'), { params: Promise.resolve({ code: 'creator-link' }) });
    expect(response.headers.get('location')).toContain('status=ineligible');
  });

  it('sends database failures to a retryable verification state', async () => {
    mock.db.mockRejectedValue(new Error('database unavailable'));
    const response = await GET(new NextRequest('https://perpsx.test/r/creator-link'), { params: Promise.resolve({ code: 'creator-link' }) });
    expect(response.headers.get('location')).toContain('status=temporarily_unavailable');
    expect(response.headers.get('location')).toContain('retryLink=creator-link');
  });

  it('sends a verified link to the invite flow and sets signed attribution', async () => {
    mock.resolve.mockResolvedValue({ id: 42, destinationPath: '/trade/6' });
    const response = await GET(new NextRequest('https://perpsx.test/r/creator-link?invite=BACKUP-CODE-1234'), { params: Promise.resolve({ code: 'creator-link' }) });
    const location = new URL(response.headers.get('location')!);
    expect(location.pathname).toBe('/invite');
    expect(location.searchParams.get('source')).toBe('kol');
    expect(location.searchParams.get('next')).toBe('/trade/6');
    expect(location.searchParams.get('code')).toBe('BACKUP-CODE-1234');
    expect(response.cookies.get('px_kol')?.value).toBe('signed-cookie');
    expect(response.cookies.get('px_kol_context')?.value).toBe('signed-cookie');
  });

  it('keeps existing first-touch attribution but refreshes the current-link identity', async () => {
    mock.resolve.mockResolvedValue({ id: 99, destinationPath: '/markets' });
    mock.readCookie.mockReturnValue({ linkId: 42, clickedAt: Date.now() - 1000 });
    const response = await GET(new NextRequest('https://perpsx.test/r/another-kol'), { params: Promise.resolve({ code: 'another-kol' }) });
    expect(response.cookies.get('px_kol')).toBeUndefined();
    expect(response.cookies.get('px_kol_context')?.value).toBe('signed-cookie');
    expect(mock.makeCookie).toHaveBeenCalledWith(99);
  });
});
