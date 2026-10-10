import { describe, expect, it } from 'vitest';
import type { Market } from '@polyperp/shared';
import { byAssetClass, monitorMarkets } from './market-monitor';

const mk = (id: string, over: Partial<Market>): Market => ({
  id, symbol: id, name: id, assetClass: 'crypto', maxLeverage: 10, maintenanceMarginPct: 0.05, initialMarginPct: 0.1,
  tickSize: 0.1, minOrderSize: 0.001, indexPrice: 100, markPrice: 100, perpPrice: 100, fundingRate: 0, nextFundingTime: '',
  change24h: 1, volume24h: 1000, openPrice24h: 99, openInterest: 2, takerDelayMs: 0, ...over,
});

describe('market monitor', () => {
  it('flags anomalies and puts flagged markets first', () => {
    const rows = monitorMarkets([
      mk('OK', { volume24h: 5000 }),
      mk('HOT', { fundingRate: 0.001, markPrice: 101, indexPrice: 100 }),
      mk('DEAD', { volume24h: 0, closeOnly: true, assetClass: 'equity' }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['HOT', 'DEAD', 'OK']);
    expect(rows[0].flags).toEqual(['extreme funding', 'wide basis']);
    expect(rows[0].basisBps).toBeCloseTo(100);
    expect(rows[1].flags).toEqual(['close-only', 'no volume']);
    expect(rows[2]).toMatchObject({ flags: [], openInterestUsd: 200 });
  });

  it('totals by asset class', () => {
    const rows = monitorMarkets([mk('A', {}), mk('B', { assetClass: 'equity', volume24h: 9000 }), mk('C', {})]);
    expect(byAssetClass(rows)).toEqual([
      { assetClass: 'equity', markets: 1, volume24h: 9000, openInterestUsd: 200 },
      { assetClass: 'crypto', markets: 2, volume24h: 2000, openInterestUsd: 400 },
    ]);
  });
});
