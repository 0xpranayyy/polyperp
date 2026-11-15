import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mock = vi.hoisted(() => ({ readCookie: vi.fn(), db: vi.fn() }));
vi.mock('@/lib/server/kol-attribution', () => ({ KOL_COOKIE: 'px_kol', KOL_INVITATION_COOKIE: 'px_kol_context', readKolCookie: mock.readCookie }));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsReadDb: mock.db }));

import { GET } from './route';

beforeEach(() => {
  vi.clearAllMocks();
  mock.readCookie.mockReturnValue({ linkId: 42 });
  mock.db.mockResolvedValue({ query: vi.fn().mockResolvedValue([{
    creator: 'Creator', current_link_id: '42', first_touch_link_id: '42',
    first_touch_creator: null, link_eligible: true, first_touch_eligible: true,
  }]) });
});

describe('KOL invitation lookup', () => {
  it('returns server-resolved inviter and eligibility from the signed cookie', async () => {
    const response = await GET(new NextRequest('https://perpsx.test/api/kol/invitation', { headers: { cookie: 'px_kol=signed' } }));
    expect(await response.json()).toEqual({
      invitation: { inviter: 'Creator', eligible: true, firstTouchInviter: null, firstTouchDiffers: false },
      verified: true,
    });
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('reports temporary unavailability rather than an invalid invite on database failure', async () => {
    mock.db.mockRejectedValue(new Error('database unavailable'));
    const response = await GET(new NextRequest('https://perpsx.test/api/kol/invitation'));
    expect(await response.json()).toMatchObject({ invitation: null, unavailable: true });
  });

  it('shows the most recently opened KOL link while preserving the original first-touch credit', async () => {
    mock.readCookie.mockImplementation((value: string | undefined) => value === 'first'
      ? { linkId: 11 }
      : value === 'current' ? { linkId: 22 } : null);
    const query = vi.fn().mockResolvedValue([{
      creator: 'New KOL', current_link_id: '22', first_touch_link_id: '11',
      first_touch_creator: 'First KOL', link_eligible: true, first_touch_eligible: false,
    }]);
    mock.db.mockResolvedValue({ query });
    const response = await GET(new NextRequest('https://perpsx.test/api/kol/invitation', {
      headers: { cookie: 'px_kol=first; px_kol_context=current' },
    }));
    expect(query.mock.calls[0][1]).toEqual([22, 11]);
    expect(await response.json()).toEqual({
      invitation: { inviter: 'New KOL', eligible: false, firstTouchInviter: 'First KOL', firstTouchDiffers: true },
      verified: true,
    });
  });
});
