import { describe, expect, it } from 'vitest';
import { summarizeFundingRates } from './funding-stats';

describe('funding rate summary', () => {
  it('averages, annualizes and accumulates rates', () => {
    const s = summarizeFundingRates([{ timestamp: 1, rate: 0.0001 }, { timestamp: 2, rate: -0.00005 }, { timestamp: 3, rate: 0.00004 }], 1)!;
    expect(s.average).toBeCloseTo(0.00003);
    expect(s.annualized).toBeCloseTo(0.2628);
    expect(s.cumulative).toBeCloseTo(0.00009);
    expect(s.positiveShare).toBeCloseTo(2 / 3);
    expect(s.latest).toBe(0.00004);
  });

  it('is null without data', () => {
    expect(summarizeFundingRates([])).toBeNull();
  });
});
