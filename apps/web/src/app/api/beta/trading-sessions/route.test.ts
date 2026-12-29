import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ requireBetaApi: vi.fn(), rewardsDb: vi.fn(), query: vi.fn() }));
vi.mock('@/lib/server/beta/http', () => ({
  betaErrorResponse: (error: Error) => Response.json({ error: error.message }, { status: 503 }),
  betaNoStore: { 'Cache-Control': 'no-store' },
  requireBetaApi: mocks.requireBetaApi,
}));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsDb: mocks.rewardsDb }));

import { GET, POST } from './route';

beforeEach(() => {
  mocks.requireBetaApi.mockReset().mockResolvedValue({ ok: true, userId: 'user-1', recoveryOnly: false });
  mocks.query.mockReset().mockResolvedValue([]);
  mocks.rewardsDb.mockResolvedValue({ query: mocks.query });
});

describe('PerpsX trading-session recovery registry', () => {
  it('lists only the signed-in user account registry without returning secrets', async () => {
    mocks.query.mockResolvedValue([{ proxy: `0x${'a'.repeat(40)}`, expires_at: '2026-12-30T00:00:00Z', revoked_at: null, created_at: '2026-12-29T00:00:00Z' }]);
    const request = new NextRequest(`https://perpsx.example/api/beta/trading-sessions?accountWallet=0x${'b'.repeat(40)}`);
    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sessions: [{ proxy: `0x${'a'.repeat(40)}`, revokedAt: null }] });
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('where user_id = $1 and account_wallet = $2'), ['user-1', `0x${'b'.repeat(40)}`]);
  });

  it('records only a PerpsX proxy address, label, and expiry', async () => {
    const request = new NextRequest('https://perpsx.example/api/beta/trading-sessions', {
      method: 'POST', headers: { origin: 'https://perpsx.example', host: 'perpsx.example', 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'register', accountWallet: `0x${'b'.repeat(40)}`, proxy: `0x${'a'.repeat(40)}`, label: 'polyperp-web', expiresAt: Date.now() + 60_000, secret: 'must-not-be-stored' }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("values ($1, $2, $3, 'polyperp-web'"), expect.arrayContaining(['user-1', `0x${'b'.repeat(40)}`, `0x${'a'.repeat(40)}`, expect.any(Number)]));
    expect(JSON.stringify(mocks.query.mock.calls)).not.toContain('must-not-be-stored');
  });

  it('rejects cross-origin writes and malformed addresses', async () => {
    const crossOrigin = new NextRequest('https://perpsx.example/api/beta/trading-sessions', { method: 'POST', headers: { origin: 'https://attacker.example', host: 'perpsx.example', 'content-type': 'application/json' }, body: '{}' });
    expect((await POST(crossOrigin)).status).toBe(403);
    const malformed = new NextRequest('https://perpsx.example/api/beta/trading-sessions', { method: 'POST', headers: { origin: 'https://perpsx.example', host: 'perpsx.example', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'register', accountWallet: 'bad', proxy: 'bad', label: 'polyperp-web', expiresAt: Date.now() + 60_000 }) });
    expect((await POST(malformed)).status).toBe(400);
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
