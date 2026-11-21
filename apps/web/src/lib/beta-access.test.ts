import { describe, expect, it, vi } from 'vitest';
import { loadBetaAccess } from './beta-access';

const jsonResponse = (status: number, value: unknown) => new Response(JSON.stringify(value), {
  status,
  headers: { 'content-type': 'application/json' },
});

describe('loadBetaAccess', () => {
  it('uses an existing beta session without requesting a Privy token', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse(200, { entitled: true }));
    const getAccessToken = vi.fn();

    await expect(loadBetaAccess(fetcher, getAccessToken)).resolves.toEqual({ entitled: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it('restores a missing beta session from the current authenticated Privy token', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, { authenticated: false }))
      .mockResolvedValueOnce(jsonResponse(200, { entitled: true }));
    const getAccessToken = vi.fn().mockResolvedValue('privy-access-token');

    await expect(loadBetaAccess(fetcher, getAccessToken)).resolves.toEqual({ entitled: true });
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/beta/session', expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: { authorization: 'Bearer privy-access-token' },
    }));
  });

  it('does not turn a failed authoritative bootstrap into access', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, {}))
      .mockResolvedValueOnce(jsonResponse(503, { error: 'beta_not_configured' }));

    await expect(loadBetaAccess(fetcher, async () => 'valid-token')).rejects.toThrow('beta_not_configured');
  });

  it('does not bootstrap when the beta profile is temporarily unavailable', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse(503, { error: 'beta_unavailable' }));
    const getAccessToken = vi.fn();

    await expect(loadBetaAccess(fetcher, getAccessToken)).rejects.toThrow('beta_unavailable');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it('does not call the session endpoint without a current Privy token', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse(401, { authenticated: false }));

    await expect(loadBetaAccess(fetcher, async () => null)).rejects.toThrow('beta_unavailable');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
