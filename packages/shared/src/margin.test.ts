import { describe, expect, it } from 'vitest';
import {
  calcCrossMarginAvailable,
  calcInitialMargin,
  calcLiquidationPrice,
  calcMarginRatio,
  calcMaxSize,
  calcUnrealizedPnl,
} from './margin';

describe('calcInitialMargin', () => {
  it('divides notional by leverage', () => {
    expect(calcInitialMargin(1000, 10)).toBe(100);
    expect(calcInitialMargin(1000, 1)).toBe(1000);
  });
});

describe('calcLiquidationPrice', () => {
  it('places a long liquidation below entry', () => {
    const liq = calcLiquidationPrice('long', 100, 10, 0.005);
    expect(liq).toBeLessThan(100);
    expect(liq).toBeCloseTo(100 * (1 - 1 / 10 + 0.005), 10);
  });

  it('places a short liquidation above entry', () => {
    const liq = calcLiquidationPrice('short', 100, 10, 0.005);
    expect(liq).toBeGreaterThan(100);
    expect(liq).toBeCloseTo(100 * (1 + 1 / 10 - 0.005), 10);
  });

  it('moves liquidation closer to entry as leverage increases', () => {
    const low = calcLiquidationPrice('long', 100, 5, 0.005);
    const high = calcLiquidationPrice('long', 100, 50, 0.005);
    expect(high).toBeGreaterThan(low);
  });
});

describe('calcUnrealizedPnl', () => {
  it('is positive for a long when price rises', () => {
    expect(calcUnrealizedPnl('long', 100, 110, 2)).toBe(20);
  });

  it('is negative for a long when price falls', () => {
    expect(calcUnrealizedPnl('long', 100, 90, 2)).toBe(-20);
  });

  it('is positive for a short when price falls', () => {
    expect(calcUnrealizedPnl('short', 100, 90, 2)).toBe(20);
  });

  it('is negative for a short when price rises', () => {
    expect(calcUnrealizedPnl('short', 100, 110, 2)).toBe(-20);
  });
});

describe('calcMarginRatio', () => {
  it('flags liquidation when equity drops below maintenance requirement', () => {
    // margin 100, pnl -95 -> equity 5, notional 1000, mmr 0.5% -> maintenance 5
    const result = calcMarginRatio(100, -96, 1000, 0.005);
    expect(result.equity).toBe(4);
    expect(result.maintenanceRequired).toBe(5);
    expect(result.isLiquidatable).toBe(true);
  });

  it('is not liquidatable while equity covers maintenance', () => {
    const result = calcMarginRatio(100, -50, 1000, 0.005);
    expect(result.isLiquidatable).toBe(false);
  });

  it('returns a zero ratio for zero notional instead of dividing by zero', () => {
    const result = calcMarginRatio(100, 0, 0, 0.005);
    expect(result.ratio).toBe(0);
    expect(Number.isFinite(result.ratio)).toBe(true);
  });
});

describe('calcCrossMarginAvailable', () => {
  it('nets balance, pnl, and margin used', () => {
    expect(calcCrossMarginAvailable(1000, 200, 50)).toBe(850);
  });

  it('never goes negative', () => {
    expect(calcCrossMarginAvailable(100, 500, -50)).toBe(0);
  });
});

describe('calcMaxSize', () => {
  it('scales with leverage and inversely with price', () => {
    expect(calcMaxSize(1000, 100, 10, 'isolated')).toBe(100);
    expect(calcMaxSize(1000, 200, 10, 'isolated')).toBe(50);
  });

  it('returns 0 for non-positive price or leverage', () => {
    expect(calcMaxSize(1000, 0, 10, 'isolated')).toBe(0);
    expect(calcMaxSize(1000, 100, 0, 'isolated')).toBe(0);
    expect(calcMaxSize(1000, -1, 10, 'isolated')).toBe(0);
  });
});
