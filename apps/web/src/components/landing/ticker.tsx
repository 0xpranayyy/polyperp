'use client';

import clsx from 'clsx';
import type { Market } from '@polyperp/shared';

export function LandingTicker({ markets }: { markets: Market[] }) {
  const items = [...markets, ...markets, ...markets];

  return (
    <div className="group relative border-y border-border/60 bg-surface/30 backdrop-blur-sm overflow-hidden">
      <div className="absolute left-0 top-0 bottom-0 w-12 sm:w-24 bg-gradient-to-r from-bg to-transparent z-10 pointer-events-none" />
      <div className="absolute right-0 top-0 bottom-0 w-12 sm:w-24 bg-gradient-to-l from-bg to-transparent z-10 pointer-events-none" />
      <div className="flex animate-marquee group-hover:[animation-play-state:paused] whitespace-nowrap py-2.5 sm:py-3">
        {items.map((m, i) => (
          <div key={`${m.id}-${i}`} className="flex items-center gap-4 sm:gap-6 px-6 sm:px-8 shrink-0">
            <span className="text-xs sm:text-sm font-medium">{m.symbol}</span>
            <span className="text-xs sm:text-sm tabular-nums text-text-muted">
              ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
            <span
              className={clsx(
                'text-[10px] sm:text-xs tabular-nums font-medium px-1.5 py-0.5 rounded',
                m.change24h >= 0 ? 'text-green bg-green/5' : 'text-red bg-red/5',
              )}
            >
              {m.change24h >= 0 ? '+' : ''}
              {m.change24h.toFixed(2)}%
            </span>
            <span className="w-1 h-1 rounded-full bg-border hidden sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}
