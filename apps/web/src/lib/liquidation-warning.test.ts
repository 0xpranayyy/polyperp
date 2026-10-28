import { describe, expect, it } from 'vitest';
import { claimLiquidationWarning, liquidationWarningKey, type WarningStorage } from './liquidation-warning';
import { isNearLiquidation, LIQ_WARN_THRESHOLD } from './risk';

function memoryStorage(): WarningStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
  };
}

describe('liquidation warnings', () => {
  it('waits until the mark is within 2% of liquidation', () => {
    expect(LIQ_WARN_THRESHOLD).toBe(0.02);
    // The reported NEAR position was about 4.55% from liquidation.
    expect(isNearLiquidation(4.7026, 4.4886, 'long')).toBe(false);
    expect(isNearLiquidation(4.57, 4.4886, 'long')).toBe(true);
  });

  it('claims one warning per position across price changes and page refreshes', () => {
    const key = liquidationWarningKey('account-1', 'instrument-42');
    const storage = memoryStorage();
    const firstPage = new Set<string>();

    expect(claimLiquidationWarning(firstPage, key, storage)).toBe(true);
    // Leave and re-enter the warning range: the existing claim remains.
    expect(claimLiquidationWarning(firstPage, key, storage)).toBe(false);
    // A new component instance after refresh sees the session record.
    expect(claimLiquidationWarning(new Set(), key, storage)).toBe(false);
    // Other accounts and positions have independent warning lifetimes.
    expect(claimLiquidationWarning(new Set(), liquidationWarningKey('account-2', 'instrument-42'), storage)).toBe(true);
  });
});
