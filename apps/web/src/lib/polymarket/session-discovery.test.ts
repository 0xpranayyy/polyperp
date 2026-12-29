import { expect, it, vi } from 'vitest';
import type { WalletClient } from 'viem';
import { discoverPolymarketSessionKeys, preparePolymarketSessionClient } from './session';

const mocks = vi.hoisted(() => ({ create: vi.fn(), mapped: vi.fn() }));
vi.mock('@polymarket/client', async (original) => ({
  ...await original<typeof import('@polymarket/client')>(), createSecureClient: mocks.create,
}));
vi.mock('@polymarket/client/viem', () => ({ signerFrom: () => ({}) }));
vi.mock('./credentials', () => ({
  loadCredentialsForSigner: vi.fn(), loadResolvedAccount: mocks.mapped,
  prepareSecureCredentialStorage: vi.fn(), loadClobApiCredentials: vi.fn(), saveClobApiCredentials: vi.fn(),
}));

const signer = '0x' + '1'.repeat(40);
const proxy = '0x' + '2'.repeat(40);
const mapped = '0x' + '3'.repeat(40);
it.each([undefined, mapped])('discovery reuses the restore client with mapping %s', async (mapping) => {
  const wallet = { account: { address: signer } } as WalletClient;
  mocks.mapped.mockReturnValue(mapping);
  const openPerpsSession = vi.fn().mockResolvedValue({ credentials: { proxy, secret: 'fixture' }, close: async () => {} });
  mocks.create.mockReset().mockResolvedValue({ account: { signer, wallet: mapping ?? signer }, openPerpsSession });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ address: signer, keys: [{ proxy, expiry: Date.now()+60000 }] })));
  try {
    await preparePolymarketSessionClient(wallet, mapping ?? signer);
    const result = await discoverPolymarketSessionKeys(wallet);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ wallet: mapping ?? signer }));
    expect(openPerpsSession).toHaveBeenCalledWith();
    expect(result.sessions[0]?.current).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});
