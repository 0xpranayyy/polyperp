import { describe, expect, it } from 'vitest';
import {
  checkLeverage,
  checkNotionalCap,
  maxLeverageAtNotional,
  maxNotionalAtLeverage,
  worstCaseNotional,
} from './risk-tiers';
import type { RiskTier } from './types';

const LADDER: RiskTier[] = [
  { lowerBound: 0, maxLeverage: 20 },
  { lowerBound: 50_000, maxLeverage: 10 },
  { lowerBound: 250_000, maxLeverage: 5 },
  { lowerBound: 1_000_000, maxLeverage: 2 },
];

describe('maxLeverageAtNotional', () => {
  it('picks the tier the notional has reached', () => {
    expect(maxLeverageAtNotional(0, LADDER, 20)).toBe(20);
    expect(maxLeverageAtNotional(49_999, LADDER, 20)).toBe(20);
    expect(maxLeverageAtNotional(50_000, LADDER, 20)).toBe(10);
    expect(maxLeverageAtNotional(999_999, LADDER, 20)).toBe(5);
    expect(maxLeverageAtNotional(5_000_000, LADDER, 20)).toBe(2);
  });

  it('falls back to the instrument max without a ladder', () => {
    expect(maxLeverageAtNotional(1_000_000, undefined, 10)).toBe(10);
    expect(maxLeverageAtNotional(1_000_000, [], 10)).toBe(10);
  });

  it('never exceeds the instrument max', () => {
    expect(maxLeverageAtNotional(0, [{ lowerBound: 0, maxLeverage: 50 }], 20)).toBe(20);
  });

  it('is order-independent', () => {
    const shuffled = [LADDER[2], LADDER[0], LADDER[3], LADDER[1]];
    expect(maxLeverageAtNotional(300_000, shuffled, 20)).toBe(5);
  });
});

describe('maxNotionalAtLeverage', () => {
  it('reports the ceiling before a step-down is required', () => {
    expect(maxNotionalAtLeverage(20, LADDER, 20)).toBe(50_000);
    expect(maxNotionalAtLeverage(10, LADDER, 20)).toBe(250_000);
    expect(maxNotionalAtLeverage(5, LADDER, 20)).toBe(1_000_000);
    expect(maxNotionalAtLeverage(2, LADDER, 20)).toBe(Infinity);
  });

  it('returns 0 above the instrument max', () => {
    expect(maxNotionalAtLeverage(25, LADDER, 20)).toBe(0);
  });
});

describe('checkLeverage', () => {
  const market = { maxLeverage: 20, riskTiers: LADDER };

  it('accepts leverage inside the applicable tier', () => {
    expect(checkLeverage(20, 10_000, market)).toEqual({ ok: true });
    expect(checkLeverage(5, 500_000, market)).toEqual({ ok: true });
  });

  it('rejects above the instrument max', () => {
    const r = checkLeverage(25, 1_000, market);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('exceeds_instrument_max');
      expect(r.permitted).toBe(20);
    }
  });

  it('rejects when notional grows into a lower tier', () => {
    const r = checkLeverage(20, 60_000, market);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('exceeds_tier_max');
      expect(r.permitted).toBe(10);
      expect(r.notionalCeiling).toBe(50_000);
    }
  });
});

describe('worstCaseNotional', () => {
  it('takes the heavier side, not the net', () => {
    // Long 10, resting buy 5, resting sell 20 → short side is heavier.
    expect(worstCaseNotional(10, 5, 20, 100)).toBe(1_500);
  });

  it('matches position size when nothing is resting', () => {
    expect(worstCaseNotional(3, 0, 0, 1_000)).toBe(3_000);
  });

  it('handles a short position', () => {
    expect(worstCaseNotional(-10, 2, 0, 50)).toBe(500);
  });
});

describe('checkNotionalCap', () => {
  const market = { maxMarketNotional: 100_000, maxLimitNotional: 1_000_000 };

  it('applies the market cap to market orders', () => {
    expect(checkNotionalCap(99_999, 'market', market)).toEqual({ ok: true });
    expect(checkNotionalCap(100_001, 'market', market)).toEqual({
      ok: false, cap: 100_000, kind: 'market',
    });
  });

  it('applies the looser limit cap to limit orders', () => {
    expect(checkNotionalCap(500_000, 'limit', market)).toEqual({ ok: true });
    expect(checkNotionalCap(2_000_000, 'limit', market)).toEqual({
      ok: false, cap: 1_000_000, kind: 'limit',
    });
  });

  it('passes when no cap is published', () => {
    expect(checkNotionalCap(1e12, 'market', {})).toEqual({ ok: true });
  });
});
