import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WalletType } from '@polymarket/client';
import type { WalletClient } from 'viem';
import { ensureFundingSession, getFundingClient } from './funding-client';
import { DepositWalletVerificationError, isPerpsAccountRegistered, PerpsAccountLookupError, setupPolymarketWallet } from './session';

vi.mock('./funding-client', () => ({
  ensureFundingSession: vi.fn(),
  getFundingClient: vi.fn(),
  walletSetupAvailable: vi.fn(),
}));

const ADDRESS = '0xAbC0000000000000000000000000000000000001';
const DEPOSIT_WALLET = '0xDeF0000000000000000000000000000000000002';

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('isPerpsAccountRegistered', () => {
  it('asks Polymarket about the lowercased address', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ registered: true })));
    vi.stubGlobal('fetch', fetchMock);
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe('registered');
    expect(fetchMock.mock.calls[0][0]).toBe(`https://api.perpetuals.polymarket.com/v1/info/registered?address=${ADDRESS.toLowerCase()}`);
  });

  it('reports an unregistered address distinctly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ registered: false }))));
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe('not_registered');
  });

  it('does not treat lookup failures or unexpected answers as unregistered', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('oops', { status: 500 })));
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe('unknown');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ registered: 'yes' }))));
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe('unknown');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')));
    await expect(isPerpsAccountRegistered(ADDRESS)).resolves.toBe('unknown');
  });
});

describe('setupPolymarketWallet', () => {
  const signer = { account: { address: ADDRESS } } as unknown as WalletClient;
  const depositClient = {
    account: { signer: ADDRESS, wallet: DEPOSIT_WALLET, walletType: WalletType.DEPOSIT_WALLET },
  };

  it('accepts only the SDK-confirmed Deposit Wallet for the connected signer', async () => {
    vi.mocked(getFundingClient).mockResolvedValue(depositClient as never);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ registered: true }))));
    await expect(setupPolymarketWallet(signer)).resolves.toEqual({ wallet: DEPOSIT_WALLET, registration: 'registered' });
    expect(ensureFundingSession).toHaveBeenCalledWith(signer);
  });

  it('rejects a wallet returned for a different signer or account type', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(getFundingClient).mockResolvedValue({
      account: { signer: '0x9999999999999999999999999999999999999999', wallet: DEPOSIT_WALLET, walletType: WalletType.DEPOSIT_WALLET },
    } as never);
    await expect(setupPolymarketWallet(signer)).rejects.toBeInstanceOf(DepositWalletVerificationError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not claim Perps setup is complete before registration is visible', async () => {
    vi.mocked(getFundingClient).mockResolvedValue(depositClient as never);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ registered: false }))));
    await expect(setupPolymarketWallet(signer)).resolves.toEqual({ wallet: DEPOSIT_WALLET, registration: 'not_registered' });
  });

  it('stops for retry when registration cannot be checked after wallet deployment', async () => {
    vi.mocked(getFundingClient).mockResolvedValue(depositClient as never);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('offline', { status: 503 })));
    await expect(setupPolymarketWallet(signer)).rejects.toBeInstanceOf(PerpsAccountLookupError);
  });
});
