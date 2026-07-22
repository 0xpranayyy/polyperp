'use client';

import { useEffect, useRef } from 'react';
import { useStore } from '@/lib/store';

/** One-shot markets fetch on app load when the live feed has not seeded yet. */
export function MarketsBootstrap() {
  const markets = useStore((s) => s.markets);
  const refreshMarkets = useStore((s) => s.refreshMarkets);
  const tried = useRef(false);

  useEffect(() => {
    if (tried.current || markets.length > 0) return;
    tried.current = true;
    void refreshMarkets();
  }, [markets.length, refreshMarkets]);

  return null;
}
