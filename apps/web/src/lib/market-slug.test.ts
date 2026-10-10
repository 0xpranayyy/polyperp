import { describe, expect, it } from 'vitest';
import { findMarketBySlug, marketSlug } from './market-slug';

describe('market slugs', () => {
  it('drops the quote currency and lower-cases', () => {
    expect(marketSlug({ symbol: 'BTC-USD' })).toBe('btc');
    expect(marketSlug({ symbol: 'NAS100-USD' })).toBe('nas100');
    expect(marketSlug({ symbol: 'XYZ.A-USD' })).toBe('xyz-a');
  });

  it('finds a market case-insensitively', () => {
    const ms = [{ symbol: 'BTC-USD' }, { symbol: 'GOLD-USD' }];
    expect(findMarketBySlug(ms, 'GOLD')).toEqual({ symbol: 'GOLD-USD' });
    expect(findMarketBySlug(ms, 'eth')).toBeUndefined();
  });
});
