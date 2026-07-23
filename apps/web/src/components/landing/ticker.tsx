'use client';

import { memo, useMemo } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import type { Market } from '@polyperp/shared';

function fmtChange(n: number | undefined) {
  const v = n ?? 0;
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function TickerItem({ m, divider }: { m: Market; divider?: boolean }) {
  const change = m.change24h ?? 0;
  const up = change >= 0;
  return (
    <Link
      href={`/trade/${m.id}`}
      className="ticker-item flex items-center gap-2.5 sm:gap-3 px-4 sm:px-7 shrink-0 snap-start min-h-[44px] active:scale-[0.98] transition-transform duration-200"
    >
      <span className="relative flex h-1.5 w-1.5 shrink-0 md:hidden" aria-hidden>
        <span className="absolute inline-flex h-full w-full rounded-full bg-green opacity-60 animate-ping" />
        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-green" />
      </span>
      <span className="text-xs sm:text-sm font-semibold tracking-tight hover:text-brand transition-colors">
        {m.symbol}
      </span>
      <span className="text-xs sm:text-sm tabular-nums text-text-muted">
        ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </span>
      <span
        className={clsx(
          'text-[10px] sm:text-xs tabular-nums font-medium px-2 py-0.5 rounded-md border transition-colors duration-300',
          up ? 'text-green bg-green/10 border-green/20' : 'text-red bg-red/10 border-red/20',
        )}
      >
        {fmtChange(change)}
      </span>
      {divider && <span className="w-px h-4 bg-border/60 ml-1 hidden sm:block" aria-hidden />}
    </Link>
  );
}

export const LandingTicker = memo(function LandingTicker({ markets }: { markets: Market[] }) {
  const doubled = useMemo(() => [...markets, ...markets], [markets]);
  if (markets.length === 0) return null;

  return (
    <>
      <div className="md:hidden relative border-y border-border/60 bg-surface/60 overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2 border-b border-border/40 bg-white/[0.02]">
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green opacity-50" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-green" />
          </span>
          <span className="text-[10px] uppercase tracking-[0.2em] text-text-dim font-medium">Live markets</span>
        </div>
        <div className="flex overflow-x-auto scrollbar-none snap-x snap-mandatory py-2.5 scroll-smooth">
          {markets.map((m) => (
            <TickerItem key={m.id} m={m} />
          ))}
        </div>
      </div>

      <div className="hidden md:block group relative border-y border-border/60 bg-gradient-to-r from-surface/80 via-surface/50 to-surface/80 backdrop-blur-md overflow-hidden">
        <div className="absolute left-0 top-0 bottom-0 w-40 bg-gradient-to-r from-bg via-bg/80 to-transparent z-10 pointer-events-none" />
        <div className="absolute right-0 top-0 bottom-0 w-40 bg-gradient-to-l from-bg via-bg/80 to-transparent z-10 pointer-events-none" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/25 to-transparent pointer-events-none" />
        <div className="absolute left-6 top-1/2 -translate-y-1/2 z-20 flex items-center gap-2 pointer-events-none">
          <span className="relative flex h-2 w-2" aria-hidden>
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green opacity-40" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-green" />
          </span>
          <span className="text-[10px] uppercase tracking-[0.18em] text-text-dim">Live</span>
        </div>
        <div className="flex animate-marquee group-hover:[animation-play-state:paused] whitespace-nowrap py-3.5 pl-20">
          {doubled.map((m, i) => (
            <TickerItem key={`${m.id}-${i}`} m={m} divider />
          ))}
        </div>
      </div>
    </>
  );
});
