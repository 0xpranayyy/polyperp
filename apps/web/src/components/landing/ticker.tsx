'use client';

import { memo } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import type { Market } from '@polyperp/shared';

export const LandingTicker = memo(function LandingTicker({ markets }: { markets: Market[] }) {
  if (markets.length === 0) return null;
  const items = [...markets, ...markets].filter(Boolean);

  return (
    <div className="group relative border-y border-border/60 bg-surface/40 backdrop-blur-sm overflow-hidden">
      <div className="absolute left-0 top-0 bottom-0 w-16 sm:w-32 bg-gradient-to-r from-bg to-transparent z-10 pointer-events-none" />
      <div className="absolute right-0 top-0 bottom-0 w-16 sm:w-32 bg-gradient-to-l from-bg to-transparent z-10 pointer-events-none" />
      <div className="flex animate-marquee group-hover:[animation-play-state:paused] whitespace-nowrap py-3">
        {items.map((m, i) => (
          <Link
            key={`${m.id}-${i}`}
            href={`/trade/${m.id}`}
            className="flex items-center gap-3 sm:gap-4 px-6 sm:px-8 shrink-0 hover:opacity-80 transition-opacity"
          >
            <span className="text-xs sm:text-sm font-medium">{m.symbol}</span>
            <span className="text-xs sm:text-sm tabular-nums text-text-muted">
              ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
            <span
              className={clsx(
                'text-[10px] sm:text-xs tabular-nums font-medium px-1.5 py-0.5 rounded-full',
                m.change24h >= 0 ? 'text-green bg-green/10' : 'text-red bg-red/10',
              )}
            >
              {m.change24h >= 0 ? '+' : ''}
              {m.change24h.toFixed(2)}%
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
});
