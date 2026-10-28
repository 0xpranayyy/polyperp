import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/server/admin/auth', () => ({
  gateAdmin: vi.fn(async () => ({ ok: false, response: NextResponse.json({ error: 'sign_in_required' }, { status: 401 }) })),
}));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsDb: vi.fn(() => { throw new Error('must not access db'); }) }));

import { GET, POST } from './posts/route';
import { GET as historyGet } from './posts/[id]/history/route';
import { POST as uploadPost } from './media/route';

describe('studio routes', () => {
  afterEach(() => vi.clearAllMocks());

  it('requires the operator session before reading or writing articles', async () => {
    const getResponse = await GET(new NextRequest('https://perpsx.test/api/studio/posts'));
    const postResponse = await POST(new NextRequest('https://perpsx.test/api/studio/posts', { method: 'POST', headers: { origin: 'https://perpsx.test', 'content-type': 'application/json' }, body: '{}' }));
    expect(getResponse.status).toBe(401);
    expect(postResponse.status).toBe(401);
  });

  it('requires the operator session before accepting media bytes', async () => {
    const response = await uploadPost(new NextRequest('https://perpsx.test/api/studio/media', { method: 'POST', headers: { origin: 'https://perpsx.test', 'content-type': 'image/png', 'content-length': '4' }, body: new Uint8Array([1, 2, 3, 4]) }));
    expect(response.status).toBe(401);
  });

  it('requires the operator session before reading publishing history', async () => {
    const response = await historyGet(new NextRequest('https://perpsx.test/api/studio/posts/1/history'), { params: Promise.resolve({ id: '1' }) });
    expect(response.status).toBe(401);
  });
});
