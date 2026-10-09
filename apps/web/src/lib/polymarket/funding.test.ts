import { describe, expect, it } from 'vitest';
import { FundingOutcomeError, normalizeFundingError, pusdToBaseUnits, validateWithdrawAmount } from './funding';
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
