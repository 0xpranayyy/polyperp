import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mock = vi.hoisted(() => ({ readCookie: vi.fn(), db: vi.fn() }));
vi.mock('@/lib/server/kol-attribution', () => ({ KOL_COOKIE: 'px_kol', readKolCookie: mock.readCookie }));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsReadDb: mock.db }));

import { GET } from './route';

beforeEach(() => {
  vi.clearAllMocks();
  mock.readCookie.mockReturnValue({ linkId: 42 });
  mock.db.mockResolvedValue({ query: vi.fn().mockResolvedValue([{ creator: 'Creator', campaign: 'Launch', link_label: 'Main', eligible: true }]) });
});

describe('KOL invitation lookup', () => {
  it('returns server-resolved inviter and eligibility from the signed cookie', async () => {
    const response = await GET(new NextRequest('https://perpsx.test/api/kol/invitation', { headers: { cookie: 'px_kol=signed' } }));
    expect(await response.json()).toEqual({
      invitation: { inviter: 'Creator', campaign: 'Launch', linkLabel: 'Main', eligible: true },
      verified: true,
    });
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('reports temporary unavailability rather than an invalid invite on database failure', async () => {
    mock.db.mockRejectedValue(new Error('database unavailable'));
    const response = await GET(new NextRequest('https://perpsx.test/api/kol/invitation'));
    expect(await response.json()).toMatchObject({ invitation: null, unavailable: true });
  });
});
