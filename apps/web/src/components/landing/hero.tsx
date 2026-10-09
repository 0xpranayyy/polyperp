'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { Candle, Market, OrderBook } from '@polyperp/shared';
import { Skeleton } from '@/components/ui';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { fmtUsd, openInterestNotional } from '@/lib/format-market';
import { TerminalPreview } from './terminal-preview';

/**
 * Landing hero: one sentence on what PerpsX is, two actions, live figures from
 * the market catalog, and a working view of The Terminal as the hero image.
 * No figure here is a fixed marketing number.
 */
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
  const maxLev = ready ? Math.max(...markets.map((m) => m.maxLeverage || 0)) : 0;
  const tradeHref = active ? `/trade/${active.id}` : DEFAULT_TRADE_HREF;

  const figures = [
    { label: 'markets', value: ready ? String(markets.length) : null },
    { label: '24h volume', value: ready ? (volume > 0 ? fmtUsd(volume) : '—') : null },
    { label: 'open interest', value: ready ? (oi > 0 ? fmtUsd(oi) : '—') : null },
  ];

  return (
    <section aria-labelledby="hero-title" className="relative">
      <div className="mx-auto max-w-[1240px] px-4 pb-20 pt-8 sm:px-8 sm:pb-28 sm:pt-16 lg:pt-20">
        <div className="hero-stagger-item mx-auto max-w-[1060px] text-center">
          <h1 id="hero-title" className="text-balance text-[2.35rem] font-semibold leading-[1.04] tracking-[-0.045em] sm:text-[3.5rem] lg:text-[4.25rem]">
            One terminal for stocks, indices, commodities and crypto.
          </h1>
          <p className="mx-auto mt-6 max-w-[620px] text-pretty text-[16px] leading-relaxed text-white/55 sm:text-[18px]">
            Perpetual futures on Polymarket Perps{maxLev > 0 && <>, with up to <span className="text-white/85">{maxLev}× leverage</span> on select markets</>}.
            Fast order entry, live data you can check, and a wallet that signs every session.
          </p>

          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href={tradeHref}
              className="inline-flex h-12 w-full max-w-[280px] items-center justify-center gap-2 rounded-full bg-brand px-7 text-[15px] font-semibold text-black transition-[filter] hover:brightness-105 focus-ring sm:w-auto">
              Launch app<ArrowUpRight aria-hidden="true" size={17} />
            </Link>
            <Link href="/markets"
              className="inline-flex h-12 w-full max-w-[280px] items-center justify-center rounded-full px-7 text-[15px] font-medium text-white/80 ring-1 ring-inset ring-white/[0.14] transition-colors hover:bg-white/[0.05] hover:text-white focus-ring sm:w-auto">
              Explore markets
            </Link>
          </div>

          <dl className="mt-8 flex flex-wrap items-baseline justify-center gap-x-7 gap-y-2 text-[14px]">
            {figures.map((f) => (
              <div key={f.label} className="flex flex-row-reverse items-baseline gap-1.5">
                <dt className="text-white/45">{f.label}</dt>
                <dd className="font-data font-semibold tabular-nums text-white">{f.value ?? <Skeleton className="inline-block h-4 w-12 align-middle" />}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="hero-stagger-item mx-auto mt-14 sm:mt-16">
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
    </section>
  );
}
