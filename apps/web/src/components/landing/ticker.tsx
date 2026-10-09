'use client';

import { memo, useMemo } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import type { Market } from '@polyperp/shared';

function fmtChange(m: Market) {
  if (!m.openPrice24h || m.openPrice24h <= 0) return '—';
  const v = m.change24h ?? 0;
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function TickerItem({ m, divider }: { m: Market; divider?: boolean }) {
  const change = m.change24h ?? 0;
  const hasChange = !!m.openPrice24h && m.openPrice24h > 0;
  const up = change >= 0;
  return (
    <Link
      href={`/trade/${m.id}`}
      className="ticker-item flex items-center gap-2.5 sm:gap-3 px-4 sm:px-7 shrink-0 snap-start min-h-[44px] active:scale-[0.98] transition-transform duration-200"
    >
      <span className="text-xs sm:text-sm font-semibold tracking-tight hover:text-brand transition-colors">
        {m.symbol}
      </span>
      <span className="text-xs sm:text-sm tabular-nums text-text-muted">
        {m.markPrice > 0 ? `$${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: Math.min(Math.max(m.priceDecimals ?? 2, 2), 8) })}` : '—'}
      </span>
      <span
        className={clsx(
          'text-micro sm:text-xs tabular-nums font-medium px-2 py-0.5 rounded-md border transition-colors duration-300',
          !hasChange ? 'text-text-dim bg-white/[0.02] border-border/40' : up ? 'text-green bg-green/10 border-green/20' : 'text-red bg-red/10 border-red/20',
        )}
      >
        {fmtChange(m)}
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
        <div className="flex overflow-x-auto scrollbar-none snap-x snap-mandatory py-2.5 scroll-smooth">
          {markets.map((m) => (
            <TickerItem key={m.id} m={m} />
          ))}
        </div>
      </div>

      <div className="hidden md:block group relative border-y border-border/60 bg-gradient-to-r from-surface/80 via-surface/50 to-surface/80 backdrop-blur-md overflow-hidden">
        <div className="absolute left-0 top-0 bottom-0 w-40 bg-gradient-to-r from-bg via-bg/80 to-transparent z-10 pointer-events-none" />
        <div className="absolute right-0 top-0 bottom-0 w-40 bg-gradient-to-l from-bg via-bg/80 to-transparent z-10 pointer-events-none" />
        <div className="flex animate-marquee group-hover:[animation-play-state:paused] whitespace-nowrap py-3.5">
          {doubled.map((m, i) => (
            <TickerItem key={`${m.id}-${i}`} m={m} divider />
          ))}
        </div>
      </div>
    </>
  );
});
