'use client';

import { useShallow } from 'zustand/react/shallow';
import { useStore } from '@/lib/store';

/**
 * Venue price precision per market id. Prices must be shown at the market's own
 * precision: a fixed two decimals turns $0.16137 into $0.16. The selector is
 * shallow-compared, so ticks that only move prices do not re-render callers.
 */
export function usePriceDecimals(): (marketId: string) => number {
  const byId = useStore(useShallow((s) => Object.fromEntries(s.markets.map((m) => [m.id, m.priceDecimals ?? 2]))));
  return (marketId: string) => byId[marketId] ?? 2;
}

export interface MarketPrecision { price: number; qty: number; minSize: number }

/** Price and quantity precision plus minimum order size per market id (shallow-compared). */
export function useMarketPrecision(): (marketId: string) => MarketPrecision {
  const byId = useStore(useShallow((s) => Object.fromEntries(s.markets.map((m) => [m.id, `${m.priceDecimals ?? 2}|${m.quantityDecimals ?? 4}|${m.minOrderSize ?? 0}`]))));
  return (marketId: string) => {
    const [price, qty, minSize] = (byId[marketId] ?? '2|4|0').split('|').map(Number);
    return { price, qty, minSize };
  };
}
