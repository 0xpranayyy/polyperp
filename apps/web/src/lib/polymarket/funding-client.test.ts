import { afterEach, describe, expect, it, vi } from 'vitest';
import { FundingBuilderAuthorizationError, fundingBuilderAuthorization } from './funding-client';

afterEach(() => vi.unstubAllGlobals());

function authorize(auth: ReturnType<typeof fundingBuilderAuthorization>, request: { method: string; path: string; body?: unknown }) {
  return (auth as unknown as { authorize: (input: typeof request) => Promise<unknown> }).authorize(request);
}

describe('funding Builder authorization', () => {
  it('forwards only the SDK relayer request and returns the signing headers', async () => {
    const headers = {
      POLY_BUILDER_API_KEY: 'key', POLY_BUILDER_TIMESTAMP: '123',
      POLY_BUILDER_PASSPHRASE: 'pass', POLY_BUILDER_SIGNATURE: 'signature',
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(headers), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const request = { method: 'POST', path: '/submit', body: { type: 'WALLET-CREATE' } };
    await expect(authorize(fundingBuilderAuthorization(), request)).resolves.toEqual(headers);
    expect(fetchMock).toHaveBeenCalledWith('/api/funding/sign', expect.objectContaining({
      method: 'POST', credentials: 'same-origin', mode: 'cors',
      body: JSON.stringify(request),
    }));
  });

  it('preserves safe server error codes instead of reducing them to a generic authorization failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'builder_not_configured' }), { status: 503 })));
    await expect(authorize(fundingBuilderAuthorization(), { method: 'POST', path: '/submit' }))
      .rejects.toMatchObject({ name: 'FundingBuilderAuthorizationError', code: 'builder_not_configured' });
  });

  it('fails closed if the signing endpoint returns an incomplete credential set', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ POLY_BUILDER_API_KEY: 'key' }), { status: 200 })));
    await expect(authorize(fundingBuilderAuthorization(), { method: 'POST', path: '/submit' }))
      .rejects.toBeInstanceOf(FundingBuilderAuthorizationError);
  });

  it('reports network failures without exposing request contents', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network details')));
    await expect(authorize(fundingBuilderAuthorization(), { method: 'POST', path: '/submit', body: { signature: 'do-not-leak' } }))
      .rejects.toMatchObject({ code: 'signer_unreachable' });
  });
});
