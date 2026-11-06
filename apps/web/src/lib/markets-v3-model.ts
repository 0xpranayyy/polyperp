import type { AssetClass, Market } from '@polyperp/shared';

export type MarketCategory = AssetClass | 'pre_ipo' | 'all' | 'starred';
export type MarketChip = 'gainers' | 'losers' | 'highFunding' | 'negativeFunding' | 'leverage50';
export type MarketSortKey = 'symbol' | 'price' | 'change' | 'funding' | 'oi' | 'volume' | 'leverage';
export type MarketSort = { key: MarketSortKey; direction: 'asc' | 'desc' };

export interface MarketFilters {
  category: MarketCategory;
  chip: MarketChip | null;
  query: string;
  starredIds: string[];
}

export interface MarketOverview {
  available: Market[];
  totalVolume: number | null;
  volumeCoverage: number;
  totalOpenInterest: number | null;
  oiWeightedFundingApr: number | null;
  advancing: number;
  declining: number;
  changeCoverage: number;
  topGainer?: Market;
  topLoser?: Market;
  highestFunding?: Market;
}

export interface MarketMovers {
  gainers: Market[];
  losers: Market[];
  funding: Market[];
}

export function hasTicker(market: Market): boolean {
  // The existing adapter represents a missing ticker with a zero mark price.
  return Number.isFinite(market.markPrice) && market.markPrice > 0;
}

export function hasKnownChange(market: Market): boolean {
  return market.openPrice24h != null && market.openPrice24h > 0 && Number.isFinite(market.change24h);
}

export function hasKnownVolume(market: Market): boolean {
  // Objects created before the availability marker was introduced retain the
  // historical assumption that their numeric volume came from a source.
  return market.volume24hAvailable ?? Number.isFinite(market.volume24h);
}

export function fundingAprPercent(market: Market): number | null {
  const interval = market.fundingIntervalHours;
  if (!hasTicker(market) || !Number.isFinite(market.fundingRate) || !interval || interval <= 0) return null;
  return market.fundingRate * (24 / interval) * 365 * 100;
}

function chipMatches(market: Market, chip: MarketChip | null, highFundingThreshold: number): boolean {
  if (!chip) return true;
  switch (chip) {
    case 'gainers': return hasKnownChange(market) && market.change24h > 0;
    case 'losers': return hasKnownChange(market) && market.change24h < 0;
    case 'highFunding': return Math.abs(fundingAprPercent(market) ?? 0) >= highFundingThreshold;
    case 'negativeFunding': return hasTicker(market) && market.fundingRate < 0;
    case 'leverage50': return market.maxLeverage >= 50;
  }
}

/** High funding means the upper quartile by absolute APR among the current feed. */
export function highFundingAprThreshold(markets: Market[]): number | null {
  const values = markets.map(fundingAprPercent).filter((value): value is number => value != null).map(Math.abs).sort((a, b) => a - b);
  if (!values.length || values[values.length - 1] === 0) return null;
  return values[Math.floor((values.length - 1) * 0.75)];
}

export function filterMarkets(markets: Market[], filters: MarketFilters): Market[] {
  const query = filters.query.trim().toLocaleLowerCase();
  const threshold = highFundingAprThreshold(markets) ?? Number.POSITIVE_INFINITY;
  return markets.filter((market) => {
    if (filters.category === 'starred' && !filters.starredIds.includes(market.id)) return false;
    if (filters.category === 'pre_ipo' && market.venueCategory !== 'pre_ipo') return false;
    if (filters.category !== 'all' && filters.category !== 'starred' && filters.category !== 'pre_ipo' && market.assetClass !== filters.category) return false;
    if (!chipMatches(market, filters.chip, threshold)) return false;
    if (query && !`${market.symbol} ${market.displaySymbol ?? ''} ${market.name}`.toLocaleLowerCase().includes(query)) return false;
    return true;
  });
}

function valueFor(market: Market, key: MarketSortKey): number | string {
  switch (key) {
    case 'symbol': return (market.displaySymbol ?? market.symbol).toLocaleLowerCase();
    case 'price': return hasTicker(market) ? market.markPrice : Number.NEGATIVE_INFINITY;
    case 'change': return hasKnownChange(market) ? market.change24h : Number.NEGATIVE_INFINITY;
    case 'funding': return hasTicker(market) ? market.fundingRate : Number.NEGATIVE_INFINITY;
    case 'oi': return hasTicker(market) ? market.openInterest * market.markPrice : Number.NEGATIVE_INFINITY;
    case 'volume': return hasTicker(market) && hasKnownVolume(market) ? market.volume24h : Number.NEGATIVE_INFINITY;
    case 'leverage': return market.maxLeverage;
  }
}

export function sortMarkets(markets: Market[], sort: MarketSort): Market[] {
  const direction = sort.direction === 'asc' ? 1 : -1;
  return [...markets].sort((a, b) => {
    const av = valueFor(a, sort.key);
    const bv = valueFor(b, sort.key);
    if (av === Number.NEGATIVE_INFINITY) return bv === av ? a.symbol.localeCompare(b.symbol) : 1;
    if (bv === Number.NEGATIVE_INFINITY) return -1;
    if (typeof av === 'string' && typeof bv === 'string') return av.localeCompare(bv) * direction;
    return ((av as number) - (bv as number)) * direction || a.symbol.localeCompare(b.symbol);
  });
}

export function nextMarketSort(current: MarketSort, key: MarketSortKey): MarketSort {
  if (current.key === key) return { key, direction: current.direction === 'desc' ? 'asc' : 'desc' };
  return { key, direction: key === 'symbol' ? 'asc' : 'desc' };
}

export function computeMarketOverview(markets: Market[]): MarketOverview {
  const available = markets.filter(hasTicker);
  const volumeMarkets = available.filter(hasKnownVolume);
  const totalVolume = volumeMarkets.length ? volumeMarkets.reduce((sum, market) => sum + market.volume24h, 0) : null;
  const totalOpenInterest = available.length ? available.reduce((sum, market) => sum + market.openInterest * market.markPrice, 0) : null;
  const fundingMarkets = available.filter((market) => market.openInterest > 0 && market.fundingIntervalHours && market.fundingIntervalHours > 0);
  const fundingWeight = fundingMarkets.reduce((sum, market) => sum + market.openInterest * market.markPrice, 0);
  const oiWeightedFundingApr = fundingWeight > 0
    ? fundingMarkets.reduce((sum, market) => sum + (fundingAprPercent(market) ?? 0) * market.openInterest * market.markPrice, 0) / fundingWeight
    : null;
  const changed = available.filter(hasKnownChange);
  const ascending = [...changed].sort((a, b) => a.change24h - b.change24h);
  const highestFunding = [...available].filter((market) => fundingAprPercent(market) != null)
    .sort((a, b) => Math.abs(fundingAprPercent(b)!) - Math.abs(fundingAprPercent(a)!))[0];

  return {
    available,
    totalVolume,
    volumeCoverage: volumeMarkets.length,
    totalOpenInterest,
    oiWeightedFundingApr,
    advancing: changed.filter((market) => market.change24h > 0).length,
    declining: changed.filter((market) => market.change24h < 0).length,
    changeCoverage: changed.length,
    topGainer: [...changed].sort((a, b) => b.change24h - a.change24h)[0],
    topLoser: ascending[0],
    highestFunding,
  };
}

export function computeMarketMovers(markets: Market[], limit = 3): MarketMovers {
  const knownChange = markets.filter((market) => hasTicker(market) && hasKnownChange(market));
  const knownFunding = markets.filter((market) => fundingAprPercent(market) != null);
  return {
    gainers: knownChange.filter((market) => market.change24h > 0).sort((a, b) => b.change24h - a.change24h).slice(0, limit),
    losers: knownChange.filter((market) => market.change24h < 0).sort((a, b) => a.change24h - b.change24h).slice(0, limit),
    funding: [...knownFunding].sort((a, b) => Math.abs(fundingAprPercent(b)!) - Math.abs(fundingAprPercent(a)!)).slice(0, limit),
  };
}

export function nextFundingCountdown(nextFundingTime: string, now = Date.now()): string | null {
  const at = Date.parse(nextFundingTime);
  if (!Number.isFinite(at)) return null;
  const seconds = Math.max(0, Math.floor((at - now) / 1000));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}

export function heatmapColor(change: number | null): string {
  if (change == null || !Number.isFinite(change)) return '#171717';
  if (change <= -6) return '#8f1d1f';
  if (change <= -3) return '#5a1718';
  if (change < 0) return '#2a1213';
  if (change < 2) return '#10291c';
  return '#16683f';
}

export function chartPoints(values: number[], width = 320, height = 92, padding = 3): string {
  if (values.length < 2 || values.some((value) => !Number.isFinite(value))) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - padding - ((value - min) / span) * (height - padding * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}
