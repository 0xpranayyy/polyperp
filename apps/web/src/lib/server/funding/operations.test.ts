import { describe, expect, it } from 'vitest';
import { parseFundingOperation } from './operations';

const base = {
  id: 'funding-op-1', kind: 'deposit', polymarketWallet: `0x${'a'.repeat(40)}`,
  createdAt: 1_800_000_000_000, updatedAt: 1_800_000_000_100,
  action: null, needsCheck: false, bridgeAddress: `0x${'b'.repeat(40)}`, bridgeStatus: 'PROCESSING',
  bridgeTxHash: null, matchedTx: null, error: null, method: 'connected-wallet', family: 'evm',
  source: { chainId: '1', chainName: 'Ethereum', address: `0x${'c'.repeat(40)}`, symbol: 'USDC', decimals: 6 },
  sourceAmountBase: '12500000', sourceTxHash: null, walletPusdBefore: '0', stage: 'bridging',
  perpsAmount: null, perpsTxHash: null,
};

describe('funding operation server journal validation', () => {
  it('extracts account-scoped searchable fields and labels snapshots as browser reported', () => {
    const parsed = parseFundingOperation(base);
    expect(parsed).toMatchObject({
      id: 'funding-op-1', wallet: `0x${'a'.repeat(40)}`, kind: 'deposit', stage: 'bridging',
      sourceChain: '1', destinationChain: '137', sourceAmountBase: '12500000',
      providerReference: `0x${'b'.repeat(40)}`, reconciliationStatus: 'browser_reported',
    });
  });

  it('rejects invalid account, stage, amount and accidental credential fields', () => {
    expect(parseFundingOperation({ ...base, polymarketWallet: 'not-wallet' })).toBeNull();
    expect(parseFundingOperation({ ...base, stage: 'credited-by-client' })).toBeNull();
    expect(parseFundingOperation({ ...base, sourceAmountBase: '1e99' })).toBeNull();
    expect(parseFundingOperation({ ...base, secret: 'never store this' })).toBeNull();
  });

  it('marks an interrupted signed operation as requiring reconciliation', () => {
    expect(parseFundingOperation({ ...base, action: { name: 'source-transfer', startedAt: 1 } })?.reconciliationStatus).toBe('needs_check');
  });
});
