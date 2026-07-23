'use client';

import { useEffect, useRef, useState } from 'react';
import type { Market } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { useIsMobile } from '@/hooks/use-media-query';

/**
 * Debounce live market ticks for marketing UI — instant first paint, then
 * coalesce WS updates so stats/ticker/hero don't flicker.
 */
export function useStableMarkets(debounceMs?: number): Market[] {
  const isMobile = useIsMobile();
  const delay = debounceMs ?? (isMobile ? 3500 : 2000);
  const markets = useStore((s) => s.markets);
  const [stable, setStable] = useState<Market[]>([]);
  const hadData = useRef(false);

  useEffect(() => {
    if (markets.length === 0) {
      hadData.current = false;
      setStable([]);
      return;
    }

    if (!hadData.current) {
      hadData.current = true;
      setStable(markets);
      return;
    }

    const id = setTimeout(() => setStable(markets), delay);
    return () => clearTimeout(id);
  }, [markets, delay]);

  return stable.length > 0 ? stable : markets;
}
