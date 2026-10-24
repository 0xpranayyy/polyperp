'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { Candle, Market, OrderBook } from '@polyperp/shared';
import { Skeleton } from '@/components/ui';
import { fmtUsd, openInterestNotional } from '@/lib/format-market';
import { TerminalPreview } from './terminal-preview';

/** The landing hero uses live venue data and the actual terminal UI, not a mockup. */
export function LandingHero({
  markets,
  showcaseMarkets,
  active,
  onSelect,
  orderbook,
  candles,
  compact,
}: {
  markets: Market[];
  showcaseMarkets: Market[];
  active: Market | undefined;
  onSelect: (m: Market) => void;
  orderbook: OrderBook | null;
  candles: Candle[];
  compact: boolean;
}) {
  const ready = markets.length > 0;
  const volume = markets.reduce((s, m) => s + (m.volume24h > 0 ? m.volume24h : 0), 0);
  const oi = markets.reduce((s, m) => s + openInterestNotional(m.openInterest, m.markPrice), 0);
  const figures = [
    { label: 'markets', value: ready ? String(markets.length) : null },
    { label: '24h volume', value: ready ? (volume > 0 ? fmtUsd(volume) : '—') : null },
    { label: 'open interest', value: ready ? (oi > 0 ? fmtUsd(oi) : '—') : null },
  ];
  const assetClasses = ['Crypto', 'Stocks', 'Indices', 'Commodities'];

  return (
    <section aria-labelledby="hero-title" className="landing-hero relative isolate overflow-hidden">
      <div aria-hidden="true" className="landing-hero__backdrop pointer-events-none absolute inset-0" />
      <div className="relative z-10 mx-auto max-w-[1440px] px-4 pb-20 pt-8 sm:px-8 sm:pb-24 sm:pt-16 lg:pt-20">
        <div className="grid items-center gap-10 xl:grid-cols-[minmax(19rem,0.82fr)_minmax(0,1.65fr)] xl:gap-10 2xl:gap-14">
          <div className="hero-stagger-item mx-auto max-w-[720px] text-center xl:mx-0 xl:max-w-none xl:text-left">
            <p className="mb-5 inline-flex items-center rounded-full border border-white/[0.1] bg-white/[0.025] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Polymarket Perps
            </p>
            <h1 id="hero-title" className="text-balance text-[2.8rem] font-semibold leading-[0.96] tracking-[-0.06em] sm:text-[4rem] xl:text-[3.65rem] 2xl:text-[4.25rem]">
              <span className="block">Perps beyond</span>
              <span className="block text-brand">crypto.</span>
            </h1>
            <ul aria-label="Market categories" className="mx-auto mt-6 flex max-w-[440px] flex-wrap justify-center gap-2 xl:mx-0 xl:justify-start">
              {assetClasses.map((assetClass) => (
                <li key={assetClass} className="rounded-full border border-white/[0.09] bg-white/[0.025] px-3 py-1.5 text-[11px] font-medium text-white/70">
                  {assetClass}
                </li>
              ))}
            </ul>
            <p className="mx-auto mt-5 max-w-[580px] text-pretty text-[15px] leading-relaxed text-white/65 sm:text-[17px] xl:mx-0">
              Compare live prices, funding and order-book depth. Check margin and estimated liquidation before placing an order.
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row xl:justify-start">
              <Link href="/invite"
                className="inline-flex h-12 w-full max-w-[280px] items-center justify-center gap-2 rounded-full bg-brand px-7 text-[15px] font-semibold text-black transition-[filter] hover:brightness-105 focus-ring sm:w-auto">
                Enter beta <ArrowUpRight aria-hidden="true" size={17} />
              </Link>
              <Link href="/markets"
                className="inline-flex h-12 w-full max-w-[280px] items-center justify-center rounded-full px-7 text-[15px] font-medium text-white/80 ring-1 ring-inset ring-white/[0.14] transition-colors hover:bg-white/[0.05] hover:text-white focus-ring sm:w-auto">
                Browse markets
              </Link>
            </div>
            <p className="mt-4 text-[12px] text-white/50">Browse markets without a wallet.</p>

            <dl className="mt-7 grid grid-cols-3 gap-2 text-left">
              {figures.map((f) => (
                <div key={f.label} className="min-w-0 rounded-xl border border-white/[0.07] bg-white/[0.025] px-2.5 py-2.5 sm:px-3 sm:py-3">
                  <dt className="truncate text-[9px] uppercase tracking-[0.1em] text-white/50 sm:text-[10px]">{f.label}</dt>
                  <dd className="mt-1 font-data text-[13px] font-semibold tabular-nums text-white sm:text-[15px]">
                    {f.value ?? <Skeleton className="inline-block h-4 w-12 align-middle" />}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="landing-hero__preview-stage hero-stagger-item mx-auto w-full min-w-0 max-w-[1000px] xl:max-w-none">
            {active ? (
              <TerminalPreview markets={showcaseMarkets} active={active} onSelect={onSelect} orderbook={orderbook} candles={candles} compact={compact} />
            ) : (
              <div className="rounded-[18px] border border-white/[0.09] bg-[#0b0b0b] p-5" aria-busy="true" aria-label="Loading market preview">
                <Skeleton className="h-6 w-56" />
                <Skeleton className="mt-4 h-9 w-48" />
                <Skeleton className="mt-5 h-[300px] w-full" />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
