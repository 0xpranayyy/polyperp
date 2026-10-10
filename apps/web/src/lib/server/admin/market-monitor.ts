import type { Market } from '@polyperp/shared';

/** Thresholds for flagging markets that need a look. */
export const FLAGS = { fundingPerInterval: 0.0005, basisBps: 50 } as const;

export interface MarketRow {
  id: string;
  symbol: string;
  assetClass: string;
  mark: number;
  change24h: number | null;
  volume24h: number;
  openInterestUsd: number;
  fundingRate: number;
  basisBps: number | null;
  maxLeverage: number;
  flags: string[];
}

export function monitorMarkets(markets: Market[]): MarketRow[] {
  return markets.map((m) => {
    const basisBps = m.indexPrice > 0 ? ((m.markPrice - m.indexPrice) / m.indexPrice) * 10_000 : null;
    const flags: string[] = [];
    if (m.settled) flags.push('settled');
    if (m.closeOnly) flags.push('close-only');
    if (Math.abs(m.fundingRate) >= FLAGS.fundingPerInterval) flags.push('extreme funding');
    if (basisBps != null && Math.abs(basisBps) >= FLAGS.basisBps) flags.push('wide basis');
    if (!(m.volume24h > 0)) flags.push('no volume');
    if (!(m.markPrice > 0)) flags.push('no price');
    return {
      id: m.id, symbol: m.symbol, assetClass: m.assetClass, mark: m.markPrice,
      change24h: m.openPrice24h != null ? m.change24h : null,
      volume24h: m.volume24h, openInterestUsd: m.openInterest * m.markPrice,
      fundingRate: m.fundingRate, basisBps, maxLeverage: m.maxLeverage, flags,
    };
  }).sort((a, b) => b.flags.length - a.flags.length || b.volume24h - a.volume24h);
}

export function byAssetClass(rows: MarketRow[]): { assetClass: string; markets: number; volume24h: number; openInterestUsd: number }[] {
  const map = new Map<string, { assetClass: string; markets: number; volume24h: number; openInterestUsd: number }>();
  for (const r of rows) {
    const b = map.get(r.assetClass) ?? { assetClass: r.assetClass, markets: 0, volume24h: 0, openInterestUsd: 0 };
    b.markets += 1; b.volume24h += r.volume24h; b.openInterestUsd += r.openInterestUsd;
    map.set(r.assetClass, b);
  }
  return [...map.values()].sort((a, b) => b.volume24h - a.volume24h);
}
