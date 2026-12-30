import { describe, expect, it } from 'vitest';
import { estimateOrderCosts, isStaleTicker } from './order-costs';
import { acknowledgedBuilderMatches, orderRejectionDiagnostic } from './order-diagnostics';

const schedule = [{ category: 'equity', makerFeeRate: '0.0001', takerFeeRate: '0.0004', tiers: [
  { makerFeeRate: '0.0001', takerFeeRate: '0.0003' },
] }];
describe('instrument fee estimates', () => {
  it('separates platform and 3 bps builder fees', () => {
    expect(estimateOrderCosts({ venueCategory: 'equity' }, 1000, 0.0003, schedule, 100))
      .toMatchObject({ platformRate: 0.0004, platformFee: 0.4, builderFee: 0.3 });
  });
  it('uses an active instrument override across asset classes', () => {
    for (const venueCategory of ['crypto', 'index', 'commodity', 'pre_ipo']) {
      const market = { venueCategory, feeOverride: { startTime: 10, endTime: 200, tiers: [
        { makerFeeRate: '0', takerFeeRate: '0.0007' },
      ] } };
      expect(estimateOrderCosts(market, 100, 0.0003, schedule, 100)?.platformRate).toBe(0.0007);
      expect(estimateOrderCosts(market, 100, 0.0003, schedule, 201)).toBeNull();
    }
  });
  it('does not invent a missing schedule or accept invalid notionals', () => {
    expect(estimateOrderCosts({ venueCategory: 'crypto' }, 100, 0.0003, schedule)).toBeNull();
    expect(estimateOrderCosts({ venueCategory: 'equity' }, NaN, 0.0003, schedule)).toBeNull();
  });
  it('detects stale, missing and future timestamps', () => {
    expect(isStaleTicker(100_000, 120_000)).toBe(false);
    expect(isStaleTicker(1, 120_000)).toBe(true);
    expect(isStaleTicker(undefined, 120_000)).toBe(true);
    expect(isStaleTicker(200_000, 120_000)).toBe(true);
  });
});
describe('builder acknowledgement and diagnostics', () => {
  const expected = { builderAddress: '0xabc', feeRate: '0.0003' };
  it('requires matching acknowledged terms', () => {
    expect(acknowledgedBuilderMatches({ address: '0xABC', feeRate: '0.000300' }, expected)).toBe(true);
    expect(acknowledgedBuilderMatches(undefined, expected)).toBe(false);
    expect(acknowledgedBuilderMatches({ address: '0xabc', feeRate: '0' }, expected)).toBe(false);
  });
  it('excludes arbitrary provider messages and signing data', () => {
    const result = orderRejectionDiagnostic({
      order: { marketId: '6', side: 'buy', type: 'market', size: 1, leverage: 5, marginMode: 'isolated' },
      error: { code: 'insufficient_margin', message: 'signature: secret value', status: 200 },
      submitted: true,
    });
    expect(result).toMatchObject({ venueCode: 'insufficient_margin', venueMessage: null, status: 200, submitted: true });
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});
