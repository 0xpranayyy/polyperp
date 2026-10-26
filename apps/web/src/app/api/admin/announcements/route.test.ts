import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ gateAdmin: vi.fn(), rewardsDb: vi.fn() }));
vi.mock('@/lib/server/admin/auth', () => ({ gateAdmin: mocks.gateAdmin }));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsDb: mocks.rewardsDb }));

import { GET, POST } from './route';

beforeEach(() => {
  mocks.gateAdmin.mockReset();
  mocks.rewardsDb.mockReset();
  mocks.gateAdmin.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'forbidden' }, { status: 403 }) });
});

describe('announcement admin authorization', () => {
  it('requires operator role for history reads', async () => {
    const response = await GET(new NextRequest('https://perpsx.example/api/admin/announcements'));
    expect(response.status).toBe(403);
    expect(mocks.gateAdmin).toHaveBeenCalledWith(expect.any(NextRequest), 'operator');
    expect(mocks.rewardsDb).not.toHaveBeenCalled();
  });

  it('requires operator role before processing writes', async () => {
    const request = new NextRequest('https://perpsx.example/api/admin/announcements', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'publish' }),
    });
    const response = await POST(request);
    expect(response.status).toBe(403);
    expect(mocks.gateAdmin).toHaveBeenCalledWith(request, 'operator');
    expect(mocks.rewardsDb).not.toHaveBeenCalled();
  });
});
