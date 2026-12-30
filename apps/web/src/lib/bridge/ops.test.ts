import { afterEach, describe, expect, it } from 'vitest';
import { useFundingOps, type FundingOp, type OpsStorage } from './ops';

describe('funding operation persistence', () => {
  afterEach(() => {
    // The store accepts injectable storage for tests; restore an isolated
    // working store so the failing adapter cannot leak into later cases.
    useFundingOps.getState().load({ get: () => null, set: () => undefined });
  });

  it('blocks creating a transaction operation when storage cannot save recovery state', () => {
    const storage: OpsStorage = {
      get: () => null,
      set: () => { throw new Error('storage blocked'); },
    };
    const store = useFundingOps.getState();
    store.load(storage);
    expect(useFundingOps.getState().persistenceAvailable).toBe(false);
    const op = {
      id: 'persist-test', kind: 'deposit', polymarketWallet: '0x' + 'a'.repeat(40), createdAt: 1, updatedAt: 1,
      action: null, needsCheck: false, bridgeAddress: null, bridgeStatus: null, bridgeTxHash: null,
      matchedTx: null, error: null, method: 'connected-wallet', family: 'evm', source: {
        chainId: '1', chainName: 'Ethereum', address: '0x' + 'b'.repeat(40), symbol: 'USDC', decimals: 6,
      }, sourceAmountBase: '10000000', sourceTxHash: null, walletPusdBefore: '0', stage: 'awaiting-funds',
      perpsAmount: null, perpsTxHash: null,
    } as FundingOp;
    expect(() => useFundingOps.getState().add(op)).toThrow('storage blocked');
    expect(useFundingOps.getState().ops).toHaveLength(0);
  });
});
