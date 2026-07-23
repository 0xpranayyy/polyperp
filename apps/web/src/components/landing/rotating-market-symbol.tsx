'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import type { Market } from '@polyperp/shared';
import { usePrefersReducedMotion } from '@/hooks/use-media-query';

const CYCLE_MS = 3400;
const PAUSE_AFTER_MANUAL_MS = 8000;

export function RotatingMarketSymbol({
  markets,
  activeMarketId,
  onMarketChange,
  className,
}: {
  markets: Market[];
  activeMarketId?: string | null;
  onMarketChange?: (market: Market | null) => void;
  className?: string;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const pool = useMemo(() => markets.filter((m) => m.symbol), [markets]);
  const displayFallback = pool.length === 0;

  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const pauseUntilRef = useRef(0);

  const pickNext = useCallback(() => {
    if (pool.length <= 1) return 0;
    let next = indexRef.current;
    while (next === indexRef.current) {
      next = Math.floor(Math.random() * pool.length);
    }
    return next;
  }, [pool.length]);

  const goToIndex = useCallback(
    (next: number, manual = false) => {
      if (pool.length === 0 || next === indexRef.current) return;
      if (manual) pauseUntilRef.current = Date.now() + PAUSE_AFTER_MANUAL_MS;
      indexRef.current = next;
      setIndex(next);
      onMarketChange?.(pool[next] ?? null);
    },
    [pool, onMarketChange],
  );

  useEffect(() => {
    if (displayFallback || pool.length === 0) return;
    const idx = activeMarketId ? pool.findIndex((m) => m.id === activeMarketId) : 0;
    const safe = idx >= 0 ? idx : 0;
    if (safe !== indexRef.current) {
      indexRef.current = safe;
      setIndex(safe);
    }
    onMarketChange?.(pool[safe] ?? null);
  }, [pool, activeMarketId, displayFallback, onMarketChange]);

  useEffect(() => {
    if (displayFallback || pool.length <= 1 || reducedMotion) return;

    const tick = () => {
      if (Date.now() < pauseUntilRef.current) return;
      goToIndex(pickNext());
    };

    const interval = setInterval(tick, CYCLE_MS);
    return () => clearInterval(interval);
  }, [pool, pickNext, goToIndex, displayFallback, reducedMotion]);

  if (displayFallback) {
    return (
      <span className={clsx('inline-block text-brand font-semibold', className)}>BTC-USD</span>
    );
  }

  const market = pool[index];

  return (
    <button
      type="button"
      onClick={() => goToIndex(pickNext(), true)}
      className={clsx(
        'inline-flex align-baseline justify-center min-w-[5.5ch] sm:min-w-[6.5ch]',
        'rounded-lg px-1 -mx-1 hover:bg-brand/[0.08] active:scale-95 transition-all duration-300',
        className,
      )}
      aria-live="polite"
      aria-label={`Currently ${market?.symbol ?? 'BTC-USD'}. Tap to shuffle markets.`}
    >
      <span className="relative inline-block overflow-hidden h-[1.15em] align-bottom">
        <span
          key={market?.id}
          className={clsx(
            'inline-block text-brand font-semibold',
            !reducedMotion && 'animate-symbol-enter',
          )}
        >
          {market?.symbol ?? 'BTC-USD'}
        </span>
      </span>
    </button>
  );
}
