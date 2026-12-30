import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const query = vi.hoisted(() => vi.fn());
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsReadDb: async () => ({ query }) }));

import { GET } from './route';

beforeEach(() => query.mockReset());

describe('KOL root referral resolver', () => {
  it('routes a case-insensitive KOL code to the canonical tracked path', async () => {
    query.mockResolvedValue([{ present: true }]);
    const response = await GET(new NextRequest('https://perpsx.test/api/kol/ref-resolver?ref=HeyZing'));
    expect(await response.json()).toEqual({ kol: true });
    expect(query).toHaveBeenCalledWith(expect.any(String), ['heyzing']);
  });

  it('preserves an existing Rewards referral when no KOL code matches', async () => {
    query.mockResolvedValue([{ present: false }]);
    const response = await GET(new NextRequest('https://perpsx.test/api/kol/ref-resolver?ref=ABCD234'));
    expect(await response.json()).toEqual({ kol: false });
  });

  it('preserves a Rewards code when a KOL code overlaps', async () => {
    query.mockResolvedValue([{ present: true, rewards_present: true }]);
    const response = await GET(new NextRequest('https://perpsx.test/api/kol/ref-resolver?ref=ABCD234'));
    expect(await response.json()).toEqual({ kol: false });
  });
});
