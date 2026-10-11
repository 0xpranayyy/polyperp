import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPerpsAccountRegistered } from './session';

const ADDRESS = '0xAbC0000000000000000000000000000000000001';

afterEach(() => { vi.unstubAllGlobals(); });

describe('isPerpsAccountRegistered', () => {
  it('asks Polymarket about the lowercased address', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ registered: true })));
    vi.stubGlobal('fetch', fetchMock);
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe(`https://api.perpetuals.polymarket.com/v1/info/registered?address=${ADDRESS.toLowerCase()}`);
  });

  it('is false for an unregistered address', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ registered: false }))));
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe(false);
  });

  it('falls back to false on errors and unexpected answers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('oops', { status: 500 })));
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ registered: 'yes' }))));
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')));
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe(false);
  });
});
