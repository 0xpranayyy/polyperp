import { describe, expect, it } from 'vitest';
import { marketIconFallbackText, normalizeMarketIconSymbol, resolveMarketIconSource } from './market-icon';
import { POLYMARKET_ICON_URLS } from '@/lib/polymarket/market-icon-sources';

describe('market icon resolution', () => {
  it('normalizes supported Perps ticker suffixes', () => {
    expect(normalizeMarketIconSymbol(' btc-usd ')).toBe('BTC');
    expect(normalizeMarketIconSymbol('ETH-PERP')).toBe('ETH');
    expect(normalizeMarketIconSymbol('cashcat')).toBe('CASHCAT');
    expect(normalizeMarketIconSymbol('BAD TICKER')).toBeNull();
  });

  it('resolves exact category/ticker pairs to verified Polymarket URLs', () => {
    const aave = resolveMarketIconSource('crypto', 'AAVE-USD');
    expect(aave).toEqual({
      src: 'https://assets.perpetuals.polymarket.com/logos/aave/277927787a83c4a2-dark.svg',
      fit: 'contain',
    });
    expect(resolveMarketIconSource('crypto', 'BTC')).toEqual({
      src: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/BTC+fullsize.png',
      fit: 'cover',
    });
    expect(resolveMarketIconSource('crypto', 'GOLD')).toBeNull();
    expect(resolveMarketIconSource('index', 'SP500-USD')?.src).toContain('/logos/sp500/');
    expect(resolveMarketIconSource('index', 'NAS100-USD')?.src).toContain('/logos/nas100/');
  });

  it('returns no remote source for missing or unsupported market metadata', () => {
    expect(resolveMarketIconSource(undefined, 'BTC')).toBeNull();
    expect(resolveMarketIconSource('crypto', 'NEWCOIN-USD')).toBeNull();
    expect(resolveMarketIconSource('crypto', 'not a ticker')).toBeNull();
  });

  it('keeps a readable initials fallback for unmapped or unresolved tickers', () => {
    expect(marketIconFallbackText('NEWCOIN-USD', 'md')).toBe('NEW');
    expect(marketIconFallbackText('', 'sm')).toBe('?');
  });

  it('keeps the source inventory on the Polymarket image hosts only', () => {
    const hosts = new Set(Object.values(POLYMARKET_ICON_URLS).map((src) => new URL(src).hostname));
    expect(hosts).toEqual(new Set(['assets.perpetuals.polymarket.com', 'polymarket-upload.s3.us-east-2.amazonaws.com']));
    expect(Object.keys(POLYMARKET_ICON_URLS).length).toBe(88);
  });
});
