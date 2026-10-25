import { describe, expect, it, vi } from 'vitest';
import { refreshWalletAccountDataInBackground } from './wallet-account-refresh';

describe('refreshWalletAccountDataInBackground', () => {
  it('returns without waiting for a slow portfolio request', async () => {
    let resolvePortfolio!: () => void;
    const portfolio = new Promise<void>((resolve) => { resolvePortfolio = resolve; });
    const refreshWallet = vi.fn(async () => {});
    const refreshPositions = vi.fn(() => portfolio);

    expect(refreshWalletAccountDataInBackground([refreshWallet, refreshPositions])).toBeUndefined();
    await Promise.resolve();
    expect(refreshWallet).toHaveBeenCalledOnce();
    expect(refreshPositions).toHaveBeenCalledOnce();

    resolvePortfolio();
    await portfolio;
  });

  it('observes refresh failures without creating an unhandled rejection', async () => {
    const refresh = vi.fn(async () => { throw new Error('portfolio unavailable'); });
    expect(() => refreshWalletAccountDataInBackground([refresh])).not.toThrow();
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledOnce();
  });
});
