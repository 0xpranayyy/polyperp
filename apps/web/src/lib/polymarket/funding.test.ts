import { describe, expect, it, vi } from 'vitest';
import { assertFundingRecoveryStorage, assertFundingWallet, clearDirectFundingAttempt, ensureExactAllowance, FundingOutcomeError, FundingWalletMismatchError, getDirectFundingAttempt, normalizeFundingError, pusdToBaseUnits, saveDirectFundingAttempt, validateWithdrawAmount } from './funding';
import { depositStatusToSettlement, withdrawalStatusToSettlement } from './adapters';

describe('pusdToBaseUnits', () => {
  it('converts to 6-decimal base units', () => {
    expect(pusdToBaseUnits(10)).toBe(BigInt(10000000));
    expect(pusdToBaseUnits(1.1)).toBe(BigInt(1100000));
  });

  it('rounds withdrawals down so they never exceed the balance', () => {
    expect(pusdToBaseUnits(12.3456789, 'down')).toBe(BigInt(12345678));
    expect(pusdToBaseUnits(12.3456789)).toBe(BigInt(12345679));
    // Float noise must not drop a whole base unit.
    expect(pusdToBaseUnits(1.1, 'down')).toBe(BigInt(1100000));
    expect(pusdToBaseUnits(0.29, 'down')).toBe(BigInt(290_000));
  });

  it('rejects non-positive and non-finite amounts', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => pusdToBaseUnits(bad)).toThrow();
    }
  });
});

describe('validateWithdrawAmount', () => {
  it('allows up to the withdrawable amount', () => {
    expect(() => validateWithdrawAmount(50, 50)).not.toThrow();
  });

  it('rejects amounts above it', () => {
    expect(() => validateWithdrawAmount(50.01, 50)).toThrow(/\$50\.00 is available to withdraw/);
  });
});

describe('external funding wallet handoff', () => {
  it('accepts the same official Polymarket wallet regardless of checksum casing', () => {
    expect(() => assertFundingWallet('0x' + 'a'.repeat(40), '0x' + 'A'.repeat(40))).not.toThrow();
  });

  it('rejects a changed or unresolved account before the direct Perps deposit signs', () => {
    expect(() => assertFundingWallet('0x' + 'a'.repeat(40), '0x' + 'b'.repeat(40))).toThrow(FundingWalletMismatchError);
    expect(() => assertFundingWallet('0x' + 'a'.repeat(40), '')).toThrow(FundingWalletMismatchError);
  });
});

describe('normalizeFundingError', () => {
  it('keeps a definite funding outcome intact', () => {
    const err = new FundingOutcomeError('Removed by a chain reorganization', false);
    expect(normalizeFundingError(err)).toBe(err);
  });
});

describe('settlement status mapping', () => {
  it('maps documented deposit statuses', () => {
    expect(depositStatusToSettlement('confirmed')).toBe('confirmed');
    expect(depositStatusToSettlement('pending')).toBe('pending');
    expect(depositStatusToSettlement('removed')).toBe('failed');
  });

  it('maps documented withdrawal statuses, including reverted ones', () => {
    expect(withdrawalStatusToSettlement('confirmed')).toBe('confirmed');
    expect(withdrawalStatusToSettlement('pending')).toBe('pending');
    expect(withdrawalStatusToSettlement('failed')).toBe('failed');
    expect(withdrawalStatusToSettlement('removed')).toBe('failed');
  });

  it('does not guess at unknown statuses', () => {
    expect(withdrawalStatusToSettlement('something_new')).toBe('submitted');
    expect(depositStatusToSettlement('something_new')).toBe('submitted');
  });
});

describe('funding error copy', () => {
  it('explains a wallet cancellation instead of blaming order settings', () => {
    const err = normalizeFundingError(new Error('User rejected the request.'));
    expect(err.message).toMatch(/Cancelled in wallet/);
  });

  it('explains a short wallet balance on deposit', () => {
    const err = normalizeFundingError(new Error('ERC20: transfer amount exceeds balance'));
    expect(err.message).toMatch(/Not enough pUSD/);
  });

  it('does not tell a withdrawing user to deposit', () => {
    const err = normalizeFundingError(new Error('insufficient balance'), 'withdraw');
    expect(err.message).toMatch(/withdrawable balance/);
    expect(err.message).not.toMatch(/deposit/i);
  });

  it('reports missing gas as POL, not as a pUSD shortfall', () => {
    for (const kind of ['deposit', 'withdraw'] as const) {
      const err = normalizeFundingError(new Error('insufficient funds for gas * price + value'), kind);
      expect(err.message).toMatch(/Not enough POL for gas/);
      expect(err.message).not.toMatch(/pUSD/);
    }
  });
});


describe('exact Perps deposit approval', () => {
  it('skips approval when the current allowance already covers this deposit', async () => {
    const approve = vi.fn(async () => undefined);
    await expect(ensureExactAllowance(BigInt(10_000_000), async () => BigInt(20_000_000), approve)).resolves.toBe(false);
    expect(approve).not.toHaveBeenCalled();
  });

  it('requests only the amount needed for this deposit', async () => {
    const approve = vi.fn(async (_amount: bigint) => undefined);
    await expect(ensureExactAllowance(BigInt(10_000_000), async () => BigInt(3_000_000), approve)).resolves.toBe(true);
    expect(approve).toHaveBeenCalledWith(BigInt(10_000_000));
  });
});

describe('direct funding ambiguity guard', () => {
  it('persists an unresolved attempt per wallet and action, then clears only that action', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    const attempt = { wallet: '0xAbC', kind: 'deposit' as const, amountBase: '10000000', startedAt: 1234 };
    saveDirectFundingAttempt(attempt);
    expect(getDirectFundingAttempt('0xabc', 'deposit')).toEqual(attempt);
    expect(getDirectFundingAttempt('0xabc', 'withdraw')).toBeNull();
    clearDirectFundingAttempt('0xabc', 'deposit');
    expect(getDirectFundingAttempt('0xabc', 'deposit')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('does not sign a funding operation when a refresh-safe guard cannot be saved', () => {
    const attempt = { wallet: '0xDef', kind: 'withdraw' as const, amountBase: '25000000', startedAt: 5678 };
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('storage disabled'); }, setItem: () => { throw new Error('storage disabled'); }, removeItem: () => { throw new Error('storage disabled'); } });
    expect(() => saveDirectFundingAttempt(attempt)).toThrow(/No transfer was submitted/);
    expect(getDirectFundingAttempt('0xdef', 'withdraw')).toBeNull();
    clearDirectFundingAttempt('0xdef', 'withdraw');
    expect(getDirectFundingAttempt('0xdef', 'withdraw')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('fails closed when browser storage cannot retain a signed-operation recovery record', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => undefined,
    });
    expect(() => assertFundingRecoveryStorage()).toThrow(/cannot save transaction recovery records/);
    expect(() => saveDirectFundingAttempt({ wallet: '0x' + 'a'.repeat(40), kind: 'withdraw', amountBase: '10000000', startedAt: 1234 }))
      .toThrow(/No transfer was submitted/);
    vi.unstubAllGlobals();
  });
});
