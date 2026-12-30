import { describe, expect, it } from 'vitest';
import type { PerpsInstrument, PerpsPortfolio, PerpsTicker } from '@polymarket/client';
import { instrumentToMarket, mapOrderStatus, portfolioToWallet } from './adapters';

describe('mapOrderStatus', () => {
  it('preserves future exchange statuses instead of mislabeling them as canceled', () => {
    expect(mapOrderStatus('new_exchange_state', 0, 1)).toBe('unknown');
  });

  it('keeps partial fills visible when the exchange adds a status', () => {
    expect(mapOrderStatus('new_exchange_state', 0.25, 1)).toBe('partial');
  });

  it('continues to map known terminal venue states', () => {
    expect(mapOrderStatus('instrument_settled', 0, 1)).toBe('settled');
  });

  it('maps documented Perps terminal outcomes and preserves partial execution', () => {
    expect(mapOrderStatus('sweep_cap_exceeded', 0.25, 1)).toBe('partial');
    expect(mapOrderStatus('sweep_cap_exceeded', 0, 1)).toBe('cancelled');
    expect(mapOrderStatus('below_min_notional', 0, 1)).toBe('rejected');
    expect(mapOrderStatus('insufficient_margin_at_fill', 0.25, 1)).toBe('partial');
    expect(mapOrderStatus('account_restricted', 0, 1)).toBe('cancelled');
    expect(mapOrderStatus('self_excluded', 0.25, 1)).toBe('partial');
  });

  it('does not infer the final outcome from order_already_terminal', () => {
    expect(mapOrderStatus('order_already_terminal', 0, 1)).toBe('unknown');
  });
});

describe('portfolioToWallet position value', () => {
  const portfolio = (totalPositionValue: string | null) => ({
    positions: [],
    margin: {
      totalAccountValue: '100',
      totalInitialMargin: '0',
      totalMaintenanceMargin: '0',
      totalPositionValue,
    },
    withdrawable: '100',
  }) as unknown as PerpsPortfolio;

  it('preserves a venue-reported zero position value', () => {
    expect(portfolioToWallet(portfolio('0')).positionValue).toBe(0);
  });

  it('leaves an unavailable aggregate unset instead of turning it into zero', () => {
    expect(portfolioToWallet(portfolio(null)).positionValue).toBeUndefined();
  });
});

describe('instrumentToMarket optional ticker data', () => {
  const instrument = {
    id: 1, symbol: 'BTC-USD', baseAsset: 'BTC', category: 'crypto', maxLeverage: 50,
    priceDecimals: 1, quantityDecimals: 3, minNotional: '1', maxMarketNotional: '1000000',
    maxLimitNotional: '1000000', fundingInterval: '1h', riskTiers: [],
  } as unknown as PerpsInstrument;
  const ticker = (extras: Record<string, unknown> = {}) => ({
    instrumentId: 1, symbol: 'BTC-USD', indexPrice: '100', markPrice: '100', lastPrice: '100', midPrice: '100',
    openInterest: '0', fundingRate: '0', nextFunding: 0, ...extras,
  }) as unknown as PerpsTicker;

  it('distinguishes omitted volume from an authoritative zero', () => {
    expect(instrumentToMarket(instrument, ticker()).volume24hAvailable).toBe(false);
    expect(instrumentToMarket(instrument, ticker({ volume24h: '0' })).volume24hAvailable).toBe(true);
  });

  it('preserves newer venue categories without misclassifying them as commodities', () => {
    expect(instrumentToMarket({ ...instrument, category: 'pre_ipo' } as PerpsInstrument).assetClass).toBe('equity');
    expect(instrumentToMarket({ ...instrument, category: 'new_category' } as PerpsInstrument)).toMatchObject({
      assetClass: 'other',
      venueCategory: 'new_category',
    });
  });
});
