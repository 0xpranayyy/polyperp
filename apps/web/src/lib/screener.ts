import type { Market } from '@polyperp/shared';

/**
 * Market screener: presets and threshold filters over live ticker data
 * (funding, open interest, volume, 24h move). Pure so it is testable.
 */
export type ScreenPreset = 'none' | 'movers' | 'funding-high' | 'funding-negative' | 'open-interest';
export interface Screen { preset: ScreenPreset; minVolume: number; minOpenInterest: number; hideCloseOnly: boolean }
export const DEFAULT_SCREEN: Screen = { preset: 'none', minVolume: 0, minOpenInterest: 0, hideCloseOnly: false };

export const PRESETS: { id: ScreenPreset; label: string; hint: string }[] = [
  { id: 'movers', label: 'Biggest movers', hint: 'Largest 24h move, up or down' },
  { id: 'funding-high', label: 'Highest funding', hint: 'Longs pay the most' },
  { id: 'funding-negative', label: 'Negative funding', hint: 'Shorts pay longs' },
  { id: 'open-interest', label: 'Most open interest', hint: 'Largest open positions in USD' },
];

/** Funding per interval, annualized as a simple (non-compounded) rate. */
export function annualizedFunding(rate: number, intervalHours = 1): number {
  return rate * (24 / (intervalHours > 0 ? intervalHours : 1)) * 365;
}

const oiUsd = (m: Market) => m.openInterest * m.markPrice;

export function applyScreen(markets: Market[], s: Screen): Market[] | null {
  let list = markets.filter((m) => m.volume24h >= s.minVolume && oiUsd(m) >= s.minOpenInterest && !(s.hideCloseOnly && m.closeOnly) && !m.settled);
  switch (s.preset) {
    case 'movers':
      return list.filter((m) => m.openPrice24h != null).sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h));
    case 'funding-high':
      return list.sort((a, b) => b.fundingRate - a.fundingRate);
    case 'funding-negative':
      return list.filter((m) => m.fundingRate < 0).sort((a, b) => a.fundingRate - b.fundingRate);
    case 'open-interest':
      return list.sort((a, b) => oiUsd(b) - oiUsd(a));
    case 'none':
      list = list.slice();
      // No preset: keep the caller's own sort.
      return s.minVolume || s.minOpenInterest || s.hideCloseOnly ? list : null;
  }
}
