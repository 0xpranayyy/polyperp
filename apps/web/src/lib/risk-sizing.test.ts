import { describe, expect, it } from 'vitest';
import { estimateLiquidation, riskSize, RiskSizeError } from './risk-sizing';

const base = { side: 'buy' as const, entry: 100, stop: 95, riskUsd: 50, leverage: 5, quantityDecimals: 3, maintenanceMarginPct: 0.01 };

describe('risk sizing', () => {
  it('sizes so the loss at the stop equals the risk', () => {
    const r = riskSize(base);
    expect(r.size).toBe(10);
    expect(r.lossAtStop).toBe(50);
    expect(r.notional).toBe(1000);
    expect(r.margin).toBe(200);
    expect(r.stopDistancePct).toBe(5);
    expect(r.warnings).toEqual([]);
  });

  it('rounds the size down to the lot so the loss never exceeds the risk', () => {
    const r = riskSize({ ...base, stop: 97, riskUsd: 10 });
    expect(r.size).toBe(3.333);
    expect(r.lossAtStop).toBeLessThanOrEqual(10);
  });

  it('works for shorts and rejects a stop on the wrong side', () => {
    expect(riskSize({ ...base, side: 'sell', stop: 104 }).size).toBe(12.5);
    expect(() => riskSize({ ...base, stop: 101 })).toThrow(RiskSizeError);
    expect(() => riskSize({ ...base, side: 'sell', stop: 99 })).toThrow(RiskSizeError);
  });

  it('warns when liquidation comes before the stop or margin is short', () => {
    const r = riskSize({ ...base, stop: 80, riskUsd: 50, leverage: 10, available: 10 });
    expect(r.warnings.join(' ')).toMatch(/liquidated before the stop/);
    expect(r.warnings.join(' ')).toMatch(/available balance/);
  });

  it('refuses sizes below the market minimum', () => {
    expect(() => riskSize({ ...base, riskUsd: 0.01, minOrderSize: 0.01 })).toThrow(/minimum/);
  });

  it('estimates liquidation inside the leverage buffer', () => {
    expect(estimateLiquidation('buy', 100, 10, 0.02)).toBeCloseTo(92);
    expect(estimateLiquidation('sell', 100, 10, 0.02)).toBeCloseTo(108);
  });
});
