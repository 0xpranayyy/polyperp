import type { Market } from '@polyperp/shared';

/** URL slug for a market's public page: `BTC-USD` → `btc`, `NAS100-USD` → `nas100`. */
export function marketSlug(m: Pick<Market, 'symbol'>): string {
  return m.symbol.replace(/-USD$/i, '').toLowerCase().replace(/[^a-z0-9-]/g, '-');
}

export function findMarketBySlug<T extends Pick<Market, 'symbol'>>(markets: T[], slug: string): T | undefined {
  const s = slug.toLowerCase();
  return markets.find((m) => marketSlug(m) === s);
}
