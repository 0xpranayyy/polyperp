import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ gateAdmin: vi.fn(), rewardsDb: vi.fn() }));
vi.mock('@/lib/server/admin/auth', () => ({ gateAdmin: mocks.gateAdmin }));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsDb: mocks.rewardsDb }));

import { GET } from './route';

beforeEach(() => {
  mocks.gateAdmin.mockReset();
  mocks.rewardsDb.mockReset();
  mocks.gateAdmin.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'forbidden' }, { status: 403 }) });
});

describe('KOL referred-user activity authorization', () => {
  it('requires an operator before querying wallet-level source records', async () => {
    const request = new NextRequest('https://perpsx.example/api/admin/kol-campaigns/1/users/0x1111111111111111111111111111111111111111/activity');
    const response = await GET(request, { params: Promise.resolve({ id: '1', address: '0x1111111111111111111111111111111111111111' }) });
    expect(response.status).toBe(403);
    expect(mocks.gateAdmin).toHaveBeenCalledWith(request, 'operator');
    expect(mocks.rewardsDb).not.toHaveBeenCalled();
  });
});
