'use client';

import { useEffect, useRef } from 'react';
import { useStore } from '@/lib/store';

const RETRY_MS = 5000;
const MAX_ATTEMPTS = 6;

/** Markets fetch on load with retries when Polymarket API is slow or fails. */
export function MarketsBootstrap() {
  const markets = useStore((s) => s.markets);
  const refreshMarkets = useStore((s) => s.refreshMarkets);
  const attempts = useRef(0);

  useEffect(() => {
    if (markets.length > 0) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const load = async () => {
      if (cancelled || markets.length > 0) return;
      attempts.current += 1;
      await refreshMarkets();
      if (cancelled) return;
      if (useStore.getState().markets.length === 0 && attempts.current < MAX_ATTEMPTS) {
        timer = setTimeout(load, RETRY_MS);
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [markets.length, refreshMarkets]);

  return null;
}
