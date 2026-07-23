'use client';

import { memo, useMemo } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import type { Market, OrderBook, Candle } from '@polyperp/shared';
import { HeroTerminal } from './hero-terminal';

function MarketUniverse({ markets }: { markets: Market[] }) {
  const items = markets.slice(0, 12);
  return (
    <div className="landing-panel landing-panel-interactive h-full flex flex-col p-4 sm:p-5">
      <p className="text-[10px] uppercase tracking-[0.18em] text-text-dim mb-3">Markets</p>
      <div className="grid grid-cols-4 gap-2 sm:gap-2.5 flex-1 content-start">
        {items.map((m, i) => (
          <Link
            key={m.id}
            href={`/trade/${m.id}`}
            className="aspect-square rounded-full bg-surface-2 border border-border/80 flex items-center justify-center text-[9px] sm:text-[10px] font-bold text-white/90 hover:border-brand/40 hover:bg-brand/10 hover:scale-105 active:scale-95 transition-all duration-300"
            style={{ animationDelay: `${i * 40}ms` }}
            title={m.name}
          >
            {m.symbol.slice(0, 3)}
          </Link>
        ))}
      </div>
    </div>
  );
}

function VolumeBars({ markets }: { markets: Market[] }) {
  const bars = useMemo(() => {
    const top = [...markets].sort((a, b) => (b.volume24h ?? 0) - (a.volume24h ?? 0)).slice(0, 8);
    const max = Math.max(...top.map((m) => m.volume24h ?? 0), 1);
    return top.map((m) => ({
      id: m.id,
      symbol: m.symbol,
      h: ((m.volume24h ?? 0) / max) * 100,
    }));
  }, [markets]);

  return (
    <div className="landing-panel landing-panel-interactive h-full flex flex-col p-4 sm:p-5">
      <p className="text-[10px] uppercase tracking-[0.18em] text-text-dim mb-3">24h volume</p>
      <div className="flex items-end justify-between gap-1 flex-1 min-h-[88px] pt-2">
        {bars.map((b, i) => (
          <Link
            key={b.id}
            href={`/trade/${b.id}`}
            className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group/bar"
          >
            <div
              className="w-full max-w-[14px] rounded-sm bg-brand/80 min-h-[4px] transition-all duration-700 group-hover/bar:bg-brand group-hover/bar:scale-y-105 origin-bottom animate-bar-grow"
              style={{ height: `${Math.max(b.h, 8)}%`, animationDelay: `${i * 60}ms` }}
            />
            <span className="text-[8px] sm:text-[9px] text-text-dim group-hover/bar:text-white truncate max-w-full transition-colors">
              {b.symbol.slice(0, 4)}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function LeverageGauge({ maxLeverage }: { maxLeverage: number }) {
  const pct = Math.min(maxLeverage / 50, 1) * 100;
  return (
    <div className="landing-panel landing-panel-interactive h-full flex flex-col p-4 sm:p-5 overflow-hidden">
      <p className="text-[10px] uppercase tracking-[0.18em] text-text-dim mb-2">Max leverage</p>
      <div className="flex-1 flex flex-col items-center justify-center relative">
        <div className="absolute inset-0 bg-brand/[0.04] blur-2xl rounded-full scale-75 pointer-events-none" />
        <svg viewBox="0 0 120 70" className="w-full max-w-[140px] relative" aria-hidden>
          <path d="M 10 60 A 50 50 0 0 1 110 60" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="6" strokeLinecap="round" />
          <path
            d="M 10 60 A 50 50 0 0 1 110 60"
            fill="none"
            stroke="#C9FF33"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={`${pct * 1.57} 157`}
            className="transition-all duration-1000 ease-out"
          />
        </svg>
        <p className="text-2xl sm:text-3xl font-semibold tabular-nums -mt-2 relative">
          {maxLeverage}
          <span className="text-brand text-lg">x</span>
        </p>
      </div>
    </div>
  );
}

function FundingStrip({ markets }: { markets: Market[] }) {
  const rows = useMemo(
    () => [...markets].sort((a, b) => Math.abs(b.fundingRate ?? 0) - Math.abs(a.fundingRate ?? 0)).slice(0, 4),
    [markets],
  );

  return (
    <div className="landing-panel landing-panel-interactive h-full flex flex-col p-4 sm:p-5">
      <p className="text-[10px] uppercase tracking-[0.18em] text-text-dim mb-3">Funding</p>
      <div className="space-y-2 flex-1">
        {rows.map((m) => {
          const rate = (m.fundingRate ?? 0) * 100;
          const up = rate >= 0;
          return (
            <Link
              key={m.id}
              href={`/trade/${m.id}`}
              className="flex items-center justify-between gap-2 text-xs rounded-lg px-2 py-1.5 -mx-2 hover:bg-white/[0.04] transition-colors group/fund"
            >
              <span className="font-medium group-hover/fund:text-white transition-colors">{m.symbol}</span>
              <span className={clsx('tabular-nums font-medium', up ? 'text-green' : 'text-red')}>
                {up ? '+' : ''}{rate.toFixed(4)}%
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function MarketsOrbit({ markets }: { markets: Market[] }) {
  const chips = markets.slice(0, 6);

  return (
    <div className="landing-panel landing-panel-interactive h-full flex flex-col p-4 sm:p-5">
      <p className="text-[10px] uppercase tracking-[0.18em] text-text-dim mb-2">24/7</p>
      <div className="relative flex-1 min-h-[100px] flex items-center justify-center">
        <div className="absolute inset-4 rounded-full border border-dashed border-white/[0.08] animate-orbit-spin" />
        <div className="absolute inset-[30%] rounded-full bg-brand/[0.08]" />
        <div className="absolute inset-0 animate-orbit-spin">
          {chips.map((m, i) => {
            const angle = (i / chips.length) * 360;
            return (
              <div
                key={m.id}
                className="absolute left-1/2 top-1/2"
                style={{ transform: `rotate(${angle}deg) translateY(-38px)` }}
              >
                <Link
                  href={`/trade/${m.id}`}
                  className="block -translate-x-1/2 animate-orbit-counter"
                >
                  <span className="text-[9px] sm:text-[10px] font-medium px-2 py-0.5 rounded-full bg-surface-2 border border-border/80 hover:border-brand/40 hover:bg-brand/10 transition-colors duration-300 whitespace-nowrap">
                    {m.symbol}
                  </span>
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export const HeroBentoGrid = memo(function HeroBentoGrid({
  markets,
  featured,
  orderbook,
  candles,
  maxLeverage,
  compact,
}: {
  markets: Market[];
  featured?: Market;
  orderbook?: OrderBook | null;
  candles?: Candle[];
  maxLeverage: number;
  compact?: boolean;
}) {
  if (markets.length === 0) return null;

  return (
    <div className="w-full max-w-4xl mx-auto mt-8 sm:mt-12 hero-stagger-item">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3 auto-rows-fr">
        <div className="col-span-2 md:col-span-1 row-span-2 min-h-[180px] animate-tilt-hover">
          <MarketUniverse markets={markets} />
        </div>
        <div className="min-h-[120px] animate-tilt-hover">
          <VolumeBars markets={markets} />
        </div>
        <div className="min-h-[120px] animate-tilt-hover">
          <LeverageGauge maxLeverage={maxLeverage} />
        </div>
        <div className="min-h-[120px] md:hidden animate-tilt-hover">
          <MarketsOrbit markets={markets} />
        </div>
        <div className="hidden md:block min-h-[120px] animate-tilt-hover">
          <FundingStrip markets={markets} />
        </div>
        {featured && (
          <div className="col-span-2 min-h-[220px] sm:min-h-[260px] animate-tilt-hover">
            <HeroTerminal market={featured} orderbook={orderbook} candles={candles} compact={compact} className="max-w-none mx-0" />
          </div>
        )}
        <div className="hidden md:block min-h-[120px] animate-tilt-hover">
          <MarketsOrbit markets={markets} />
        </div>
        <div className="col-span-2 md:col-span-1 md:hidden min-h-[120px] animate-tilt-hover">
          <FundingStrip markets={markets} />
        </div>
      </div>
    </div>
  );
});
