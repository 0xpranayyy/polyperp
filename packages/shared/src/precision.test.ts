import { describe, expect, it } from 'vitest';
import {
  formatQuantized,
  isQuantized,
  quantize,
  significantFigures,
} from './precision';

describe('significantFigures', () => {
  it('counts digits, ignoring leading and trailing zeros', () => {
    expect(significantFigures(97500.12)).toBe(7);
    expect(significantFigures(97500)).toBe(3);
    expect(significantFigures(1.2345)).toBe(5);
    expect(significantFigures(0.00012345)).toBe(5);
    expect(significantFigures(0)).toBe(0);
  });
});

describe('quantize', () => {
  // The motivating case: valid for price_decimals=2, rejected for sig figs.
  it('clamps a BTC price to 5 significant figures', () => {
    expect(quantize(97500.12, 2, 'down')).toBe(97500);
    expect(isQuantized(97500.12, 2)).toBe(false);
    expect(isQuantized(quantize(97500.12, 2, 'down'), 2)).toBe(true);
  });

  it('respects the decimal limit when it is the tighter constraint', () => {
    // 5 sig figs would allow 1.2346, but price_decimals=2 does not.
    expect(quantize(1.23456, 2, 'down')).toBe(1.23);
    expect(quantize(1.23456, 4, 'down')).toBe(1.2345);
  });

  it('respects the sig-fig limit when it is the tighter constraint', () => {
    // price_decimals=2 would allow 123456.78; 5 sig figs does not.
    expect(quantize(123456.78, 2, 'down')).toBe(123450);
    expect(isQuantized(123450, 2)).toBe(true);
  });

  it('rounds a buy limit down and a sell limit up', () => {
    // At this magnitude 5 sig figs means a step of 1, so the legal neighbours
    // of 97509.99 are 97509 and 97510.
    expect(quantize(97509.99, 2, 'down')).toBe(97509);
    expect(quantize(97500.01, 2, 'up')).toBe(97501);
  });

  it('never leaves more than 5 sig figs when rounding up carries a decade', () => {
    const out = quantize(99999.9, 2, 'up');
    expect(significantFigures(out)).toBeLessThanOrEqual(5);
    expect(isQuantized(out, 2)).toBe(true);
  });

  it('handles sub-dollar prices without losing precision to the sig-fig rule', () => {
    expect(quantize(0.0012345678, 6, 'down')).toBe(0.001234);
    expect(isQuantized(0.001234, 6)).toBe(true);
  });

  it('treats direction as floor/ceil on the signed value', () => {
    expect(quantize(-1.23456, 2, 'down')).toBe(-1.24);
    expect(quantize(-1.23456, 2, 'up')).toBe(-1.23);
  });

  it('returns 0 for zero and non-finite input', () => {
    expect(quantize(0, 2)).toBe(0);
    expect(quantize(Number.NaN, 2)).toBe(0);
    expect(quantize(Number.POSITIVE_INFINITY, 2)).toBe(0);
  });

  it('produces output that always satisfies both limits', () => {
    const decimalsByCase = [0, 1, 2, 4, 6];
    const values = [
      0.000001234, 0.5, 1, 1.5, 9.99999, 42.4242, 185.337,
      3650.49, 97500.12, 123456.78, 2_650_000.5, 999999999,
    ];
    for (const decimals of decimalsByCase) {
      for (const v of values) {
        for (const dir of ['down', 'up', 'nearest'] as const) {
          const out = quantize(v, decimals, dir);
          if (out === 0) continue;
          expect(isQuantized(out, decimals), `${v} @${decimals} ${dir} -> ${out}`).toBe(true);
        }
      }
    }
  });
});

describe('formatQuantized', () => {
  it('emits a fixed-point string at the instrument decimals', () => {
    expect(formatQuantized(97500.12, 2, 'down')).toBe('97500.00');
    expect(formatQuantized(1.5, 4, 'down')).toBe('1.5000');
  });
});
