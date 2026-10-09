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
