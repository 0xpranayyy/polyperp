import { describe, expect, it } from 'vitest';
import { calcFundingPayment, calcFundingRate } from './funding';

describe('calcFundingRate', () => {
  it('is positive when perp trades above index', () => {
    const rate = calcFundingRate(101, 100);
    expect(rate).toBeGreaterThan(0);
  });

  it('is negative when perp trades below index', () => {
    const rate = calcFundingRate(99, 100);
    expect(rate).toBeLessThan(0);
  });

  it('returns 0 for a non-positive index price instead of dividing by zero', () => {
    expect(calcFundingRate(100, 0)).toBe(0);
    expect(calcFundingRate(100, -10)).toBe(0);
  });

  it('clamps to the +/-0.75% band on extreme premiums', () => {
    expect(calcFundingRate(1000, 100)).toBe(0.0075);
    expect(calcFundingRate(1, 100)).toBe(-0.0075);
  });
});

describe('calcFundingPayment', () => {
  it('longs pay shorts when the rate is positive', () => {
    const payment = calcFundingPayment(2, 100, 0.001, true);
    expect(payment).toBeLessThan(0);
    expect(payment).toBeCloseTo(-0.2, 10);
  });

  it('shorts receive when the rate is positive', () => {
    const payment = calcFundingPayment(2, 100, 0.001, false);
    expect(payment).toBeGreaterThan(0);
    expect(payment).toBeCloseTo(0.2, 10);
  });

  it('flips sign when the rate is negative', () => {
    const longPayment = calcFundingPayment(2, 100, -0.001, true);
    expect(longPayment).toBeGreaterThan(0);
  });
});
