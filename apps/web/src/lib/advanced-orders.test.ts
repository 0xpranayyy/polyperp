import { describe, expect, it } from 'vitest';
import { buildLadder, crossingLegs, planTwap, PlanError } from './advanced-orders';

describe('scale (ladder) orders', () => {
  it('spaces prices evenly and splits size, remainder on the last leg', () => {
    const legs = buildLadder({ fromPrice: 80_000, toPrice: 82_000, count: 5, totalSize: 1, priceDecimals: 1, quantityDecimals: 3, minSize: 0.001 });
    expect(legs.map((l) => l.price)).toEqual([80_000, 80_500, 81_000, 81_500, 82_000]);
    expect(legs.map((l) => l.size)).toEqual([0.2, 0.2, 0.2, 0.2, 0.2]);
    const odd = buildLadder({ fromPrice: 1, toPrice: 2, count: 3, totalSize: 1, priceDecimals: 2, quantityDecimals: 2, minSize: 0.01 });
    expect(odd.map((l) => l.size)).toEqual([0.33, 0.33, 0.34]);
  });

  it('respects the venue’s 5 significant figures on prices', () => {
    const legs = buildLadder({ fromPrice: 82_000.4, toPrice: 82_010.4, count: 2, totalSize: 1, priceDecimals: 1, quantityDecimals: 3, minSize: 0 });
    expect(legs.map((l) => l.price)).toEqual([82_000, 82_010]);
  });

  it('refuses legs below the minimum size and duplicate prices', () => {
    expect(() => buildLadder({ fromPrice: 1, toPrice: 2, count: 10, totalSize: 0.005, priceDecimals: 2, quantityDecimals: 3, minSize: 0.001 })).toThrow(PlanError);
    expect(() => buildLadder({ fromPrice: 82_000, toPrice: 82_002, count: 5, totalSize: 1, priceDecimals: 1, quantityDecimals: 3, minSize: 0 })).toThrow(/same price/);
  });

  it('finds legs that would take liquidity', () => {
    const legs = [{ price: 99, size: 1 }, { price: 101, size: 1 }];
    expect(crossingLegs(legs, 'buy', 100)).toEqual([{ price: 101, size: 1 }]);
    expect(crossingLegs(legs, 'sell', 100)).toEqual([{ price: 99, size: 1 }]);
  });
});

describe('TWAP', () => {
  it('splits into equal slices spaced over the duration', () => {
    const p = planTwap({ totalSize: 1, slices: 4, durationMinutes: 20, quantityDecimals: 3, minSize: 0.001 });
    expect(p.sliceSizes).toEqual([0.25, 0.25, 0.25, 0.25]);
    expect(p.intervalMs).toBe(300_000);
  });

  it('keeps a floor between slices and validates inputs', () => {
    expect(planTwap({ totalSize: 1, slices: 60, durationMinutes: 1, quantityDecimals: 3, minSize: 0 }).intervalMs).toBe(5_000);
    expect(() => planTwap({ totalSize: 0.001, slices: 10, durationMinutes: 10, quantityDecimals: 3, minSize: 0.001 })).toThrow(/below the minimum/);
    expect(() => planTwap({ totalSize: 1, slices: 1, durationMinutes: 10, quantityDecimals: 3, minSize: 0 })).toThrow();
  });
});
