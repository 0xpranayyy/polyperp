import { describe, expect, it } from 'vitest';
import type { Market } from '@polyperp/shared';
import { annualizedFunding, applyScreen, DEFAULT_SCREEN } from './screener';

const mk = (id: string, over: Partial<Market>): Market => ({
  id, symbol: id, name: id, assetClass: 'crypto', maxLeverage: 10, maintenanceMarginPct: 0.05, initialMarginPct: 0.1,
  tickSize: 0.1, minOrderSize: 0.001, indexPrice: 1, markPrice: 1, perpPrice: 1, fundingRate: 0, nextFundingTime: '',
  change24h: 0, volume24h: 0, openPrice24h: 1, openInterest: 0, takerDelayMs: 0, ...over,
});

const markets = [
  mk('A', { change24h: -9, fundingRate: 0.0001, volume24h: 5e6, openInterest: 100, markPrice: 100 }),
  mk('B', { change24h: 4, fundingRate: -0.0002, volume24h: 2e5, openInterest: 10, markPrice: 50 }),
  mk('C', { change24h: 12, fundingRate: 0.0003, volume24h: 9e6, openInterest: 1, markPrice: 10, closeOnly: true }),
  mk('D', { openPrice24h: undefined, change24h: 0, fundingRate: -0.00001, volume24h: 1e3 }),
];

describe('screener', () => {
  it('ranks movers by absolute change and skips unknown changes', () => {
    expect(applyScreen(markets, { ...DEFAULT_SCREEN, preset: 'movers' })!.map((m) => m.id)).toEqual(['C', 'A', 'B']);
  });

  it('finds negative funding, most negative first', () => {
    expect(applyScreen(markets, { ...DEFAULT_SCREEN, preset: 'funding-negative' })!.map((m) => m.id)).toEqual(['B', 'D']);
  });

  it('applies volume, open interest and close-only filters', () => {
    expect(applyScreen(markets, { ...DEFAULT_SCREEN, preset: 'funding-high', minVolume: 1e5, hideCloseOnly: true })!.map((m) => m.id)).toEqual(['A', 'B']);
    expect(applyScreen(markets, { ...DEFAULT_SCREEN, preset: 'open-interest', minOpenInterest: 400 })!.map((m) => m.id)).toEqual(['A', 'B']);
  });

  it('returns null with no preset or filter so the list keeps its own sort', () => {
    expect(applyScreen(markets, DEFAULT_SCREEN)).toBeNull();
  });

  it('annualizes funding per interval', () => {
    expect(annualizedFunding(0.0001, 1)).toBeCloseTo(0.876);
    expect(annualizedFunding(0.0001, 8)).toBeCloseTo(0.1095);
  });
});
