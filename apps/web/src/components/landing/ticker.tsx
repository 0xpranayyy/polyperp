'use client';

import { memo } from 'react';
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
      className="flex items-center gap-2.5 sm:gap-3 px-4 sm:px-7 shrink-0 snap-start min-h-[44px] active:opacity-70"
    >
      <span className="text-xs sm:text-sm font-semibold tracking-tight">{m.symbol}</span>
      <span className="text-xs sm:text-sm tabular-nums text-text-muted">
        ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </span>
      <span
        className={clsx(
          'text-[10px] sm:text-xs tabular-nums font-medium px-2 py-0.5 rounded-md border',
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
  if (markets.length === 0) return null;

  return (
    <>
      {/* Mobile: native horizontal scroll — no infinite animation (better touch + perf) */}
      <div className="md:hidden relative border-y border-border/60 bg-surface/60 overflow-hidden">
        <div className="flex overflow-x-auto scrollbar-none snap-x snap-mandatory py-2 -mx-0">
          {markets.map((m) => (
            <TickerItem key={m.id} m={m} />
          ))}
        </div>
      </div>

      {/* Desktop: marquee */}
      <div className="hidden md:block group relative border-y border-border/60 bg-gradient-to-r from-surface/80 via-surface/50 to-surface/80 backdrop-blur-md overflow-hidden">
        <div className="absolute left-0 top-0 bottom-0 w-40 bg-gradient-to-r from-bg via-bg/80 to-transparent z-10 pointer-events-none" />
        <div className="absolute right-0 top-0 bottom-0 w-40 bg-gradient-to-l from-bg via-bg/80 to-transparent z-10 pointer-events-none" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/20 to-transparent pointer-events-none" />
        <div className="flex animate-marquee group-hover:[animation-play-state:paused] whitespace-nowrap py-3.5">
          {[...markets, ...markets].map((m, i) => (
            <TickerItem key={`${m.id}-${i}`} m={m} divider />
          ))}
        </div>
      </div>
    </>
  );
});
