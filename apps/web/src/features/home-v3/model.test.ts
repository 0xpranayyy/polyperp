import { describe, expect, it } from 'vitest';
import type { Market } from '@polyperp/shared';
import {
  demo,
  homePrice,
  knownChange,
  knownFunding,
  geometry,
  observe,
  riskOf,
  venueStats,
} from './model';
const market = {
  markPrice: 100,
  maxLeverage: 50,
  maintenanceMarginPct: 0.01,
  volume24h: 0,
  openInterest: 3,
} as Market;
describe('homepage financial and chart safety', () => {
  it('uses market maintenance for illustrative long liquidation', () => {
    expect(demo(market, 10)).toEqual({
      liquidation: 91,
      distance: 9,
      notional: 10000,
    });
    for (const leverage of [0, -1, 51, NaN, Infinity])
      expect(demo(market, leverage)).toBeNull();
    expect(demo(undefined, 10)).toBeNull();
    expect(demo({ ...market, markPrice: 0 }, 10)).toBeNull();
  });
  it('does not invent sparse chart history and handles flat prices', () => {
    expect(geometry([])).toBeNull();
    expect(geometry([{ time: 1, price: 100 }])).toBeNull();
    const g = geometry([
      { time: 10, price: 100 },
      { time: 20, price: 100 },
      { time: 50, price: 100 },
    ]);
    expect(g?.path).not.toMatch(/NaN|Infinity/);
    expect(g?.coords[1].x).toBe(250);
    expect(
      geometry([
        { time: 1, price: NaN },
        { time: 2, price: 20 },
      ]),
    ).toBeNull();
  });
  it('bounds real observations and rejects duplicates and invalid prices', () => {
    let points: { time: number; price: number }[] = [];
    for (let n = 1; n < 220; n++)
      points = observe(points, { time: n, price: n });
    expect(points).toHaveLength(180);
    expect(observe(points, { time: 300, price: 219 }).at(-1)).toEqual({
      time: 300,
      price: 219,
    });
    expect(observe(points, { time: 100, price: 300 })).toBe(points);
    expect(observe(points, { time: 300, price: NaN })).toBe(points);
  });
  it('retains legitimate zero volume and withholds incomplete venue totals', () => {
    expect(venueStats([])).toBeNull();
    expect(venueStats([market])).toEqual({
      count: 1,
      volume: 0,
      interest: 300,
    });
    expect(
      venueStats([{ ...market, volume24hAvailable: false }])?.volume,
    ).toBeNull();
    expect(venueStats([{ ...market, markPrice: 0 }])?.interest).toBeNull();
  });
  it('classifies risk at boundaries', () => {
    expect([2.9, 3, 7.9, 8].map(riskOf)).toEqual([
      'High',
      'Elevated',
      'Elevated',
      'Lower',
    ]);
  });
});

describe('unknown funding and session changes', () => {
  it('distinguishes an unknown session open from a real unchanged price', () => {
    expect(knownChange({ ...market, change24h: 0 })).toBeNull();
    expect(knownChange({ ...market, change24h: 0, openPrice24h: 100 })).toBe(0);
  });
  it('withholds an adapter funding fallback without a venue payment time', () => {
    expect(
      knownFunding({ ...market, fundingRate: 0, nextFundingTime: '' }),
    ).toBeNull();
    expect(
      knownFunding({
        ...market,
        fundingRate: 0,
        nextFundingTime: '2026-11-07T12:00:00Z',
      }),
    ).toBe(0);
  });
});

describe('small market quotes', () => {
  it('keeps venue precision and never rounds a valid tiny quote to zero', () => {
    expect(homePrice(0.00000012, 8)).toBe('$0.00000012');
    expect(homePrice(1e-25)).toBe('$1.00e-25');
    expect(homePrice(0)).toBe('—');
    expect(homePrice(Infinity)).toBe('—');
  });
});
