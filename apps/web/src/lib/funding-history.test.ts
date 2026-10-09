import { describe, expect, it } from 'vitest';
import type { FundingPayment } from '@polyperp/shared';
import { fundingDirection, signedFunding, summarizeFunding } from './funding-history';

describe('funding direction (positive rate: longs pay shorts)', () => {
  it('derives paid / received from rate and signed size', () => {
    expect(fundingDirection(0.0001, 2)).toBe('paid'); // long, positive rate
    expect(fundingDirection(0.0001, -2)).toBe('received'); // short, positive rate
    expect(fundingDirection(-0.0001, 2)).toBe('received'); // long, negative rate
    expect(fundingDirection(-0.0001, -2)).toBe('paid'); // short, negative rate
    expect(fundingDirection(0, 2)).toBe('none');
  });

  it('signs the amount from the account’s view regardless of how `funding` is signed', () => {
    expect(signedFunding(0.0001, 2, 1.25)).toEqual({ amount: -1.25, direction: 'paid' });
    expect(signedFunding(0.0001, 2, -1.25)).toEqual({ amount: -1.25, direction: 'paid' });
    expect(signedFunding(0.0001, -2, 1.25)).toEqual({ amount: 1.25, direction: 'received' });
  });

  it('keeps the venue value when the side cannot be derived', () => {
    expect(signedFunding(0, 2, 0)).toEqual({ amount: 0, direction: 'none' });
  });
});

describe('funding summary', () => {
  const p = (marketId: string, amount: number): FundingPayment => ({ id: `${marketId}${amount}`, marketId, positionId: '', userId: '', rate: 0, amount, timestamp: '' });
  it('splits paid and received and breaks down by market, largest net first', () => {
    const s = summarizeFunding([p('6', -1.5), p('6', -0.5), p('7', 3), p('7', -1), p('8', 0.2)]);
    expect(s.paid).toBeCloseTo(3);
    expect(s.received).toBeCloseTo(3.2);
    expect(s.net).toBeCloseTo(0.2);
    expect(s.count).toBe(5);
    expect(s.byMarket.map((m) => m.marketId)).toEqual(['6', '7', '8']);
    expect(s.byMarket[0]).toMatchObject({ paid: 2, received: 0, net: -2, count: 2 });
  });
});
