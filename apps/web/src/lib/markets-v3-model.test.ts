import { describe, expect, it } from 'vitest';
import type { Market } from '@polyperp/shared';
import {
  chartPoints, computeMarketMovers, computeMarketOverview, filterMarkets, fundingAprPercent, heatmapColor,
  hasKnownChange, nextFundingCountdown, nextMarketSort, sortMarkets,
} from './markets-v3-model';

const market = (overrides: Partial<Market> = {}): Market => ({
  id: 'btc', symbol: 'BTC-USD', name: 'Bitcoin', assetClass: 'crypto', maxLeverage: 50,
  maintenanceMarginPct: 0.01, initialMarginPct: 0.02, tickSize: 0.1, minOrderSize: 0.001,
  indexPrice: 100, markPrice: 100, perpPrice: 100, fundingRate: 0.0001, nextFundingTime: '2026-11-06T08:00:00.000Z',
  change24h: 2, volume24h: 1000, volume24hAvailable: true, openPrice24h: 98, openInterest: 10, takerDelayMs: 0,
  fundingIntervalHours: 1, ...overrides,
});

describe('Markets v3 model', () => {
  it('annualizes the real market funding interval and preserves sign', () => {
    expect(fundingAprPercent(market())).toBeCloseTo(87.6);
    expect(fundingAprPercent(market({ fundingIntervalHours: 8 }))).toBeCloseTo(10.95);
    expect(fundingAprPercent(market({ fundingRate: -0.0001 }))).toBeCloseTo(-87.6);
    expect(fundingAprPercent(market({ fundingIntervalHours: undefined }))).toBeNull();
  });

  it('filters by category, one active chip, starred ID, and search', () => {
    const btc = market();
    const eth = market({ id: 'eth', symbol: 'ETH-USD', name: 'Ethereum', assetClass: 'crypto', change24h: -4, openPrice24h: 104, maxLeverage: 20 });
    const gold = market({ id: 'gold', symbol: 'GOLD-USD', name: 'Gold', assetClass: 'commodity' });
    expect(filterMarkets([btc, eth, gold], { category: 'crypto', chip: 'gainers', query: 'btc', starredIds: [] })).toEqual([btc]);
    expect(filterMarkets([btc, eth, gold], { category: 'starred', chip: null, query: '', starredIds: ['eth'] })).toEqual([eth]);
    expect(filterMarkets([btc, eth, gold], { category: 'all', chip: 'losers', query: '', starredIds: [] })).toEqual([eth]);
  });

  it('keeps new venue categories distinct from the four primary asset groups', () => {
    const preIpo = market({ id: 'pre-ipo', assetClass: 'equity', venueCategory: 'pre_ipo' });
    const future = market({ id: 'future', assetClass: 'other', venueCategory: 'future_asset' });
    expect(filterMarkets([preIpo, future], { category: 'pre_ipo', chip: null, query: '', starredIds: [] })).toEqual([preIpo]);
    expect(filterMarkets([preIpo, future], { category: 'other', chip: null, query: '', starredIds: [] })).toEqual([future]);
  });

  it('keeps missing changes unknown and sorts missing ticker values last', () => {
    const unknown = market({ id: 'unknown', symbol: 'UNK-USD', markPrice: 0, openPrice24h: undefined, volume24h: 0 });
    expect(hasKnownChange(unknown)).toBe(false);
    expect(sortMarkets([unknown, market()], { key: 'volume', direction: 'desc' }).at(-1)).toBe(unknown);
    expect(filterMarkets([unknown], { category: 'all', chip: 'gainers', query: '', starredIds: [] })).toEqual([]);
  });

  it('does not turn omitted volume into a reported zero or include it in totals', () => {
    const reportedZero = market({ volume24h: 0, volume24hAvailable: true });
    const unavailable = market({ id: 'unknown-volume', volume24h: 0, volume24hAvailable: false });
    const result = computeMarketOverview([reportedZero, unavailable]);
    expect(result.totalVolume).toBe(0);
    expect(result.volumeCoverage).toBe(1);
    expect(sortMarkets([unavailable, reportedZero], { key: 'volume', direction: 'desc' })).toEqual([reportedZero, unavailable]);
    expect(computeMarketOverview([unavailable]).totalVolume).toBeNull();
  });

  it('derives aggregate OI-weighted funding and breadth only from known data', () => {
    const a = market({ openInterest: 10, markPrice: 100, volume24h: 50, change24h: 2 });
    const b = market({ id: 'eth', symbol: 'ETH-USD', openInterest: 10, markPrice: 200, volume24h: 25, change24h: -1, fundingRate: 0.0002 });
    const unknown = market({ id: 'unknown', markPrice: 0, openPrice24h: undefined });
    const result = computeMarketOverview([a, b, unknown]);
    expect(result.totalVolume).toBe(75);
    expect(result.totalOpenInterest).toBe(3000);
    expect(result.oiWeightedFundingApr).toBeCloseTo((fundingAprPercent(a)! * 1000 + fundingAprPercent(b)! * 2000) / 3000);
    expect(result.advancing).toBe(1);
    expect(result.declining).toBe(1);
    expect(result.changeCoverage).toBe(2);
  });

  it('builds movers from only ticker-backed, known values', () => {
    const up = market({ id: 'up', change24h: 5 });
    const down = market({ id: 'down', symbol: 'DOWN-USD', change24h: -2 });
    const unavailable = market({ id: 'unknown', symbol: 'UNK-USD', openPrice24h: undefined, volume24hAvailable: false });
    const movers = computeMarketMovers([up, down, unavailable]);
    expect(movers.gainers.map((item) => item.id)).toEqual(['up']);
    expect(movers.losers.map((item) => item.id)).toEqual(['down']);
  });

  it('sorts with stable direction behavior and returns real countdown/heatmap/chart values', () => {
    expect(nextMarketSort({ key: 'volume', direction: 'desc' }, 'volume').direction).toBe('asc');
    expect(nextMarketSort({ key: 'volume', direction: 'asc' }, 'symbol').direction).toBe('asc');
    expect(nextFundingCountdown('2026-11-06T08:00:10.000Z', Date.parse('2026-11-06T08:00:00.000Z'))).toBe('00:00:10');
    expect(nextFundingCountdown('', 0)).toBeNull();
    expect(heatmapColor(null)).toBe('#171717');
    expect(heatmapColor(-6)).toBe('#8f1d1f');
    expect(chartPoints([1, 2])).toContain('0.0,');
    expect(chartPoints([1])).toBe('');
  });
});
