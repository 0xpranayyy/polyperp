'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { Candle, Market, OrderBook } from '@polyperp/shared';
import { Skeleton } from '@/components/ui';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { fmtUsd, openInterestNotional } from '@/lib/format-market';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { HeroShowcase } from './hero-showcase';

/**
 * Landing hero: what PerpsX is in one line, two actions, live proof figures,
 * and a live preview of The Terminal. Figures come from the loaded market
 * catalog; nothing here is a fixed marketing number.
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

  const proof = [
    { label: 'Markets', value: ready ? String(markets.length) : null },
    { label: '24h volume', value: ready ? (volume > 0 ? fmtUsd(volume) : '—') : null },
    { label: 'Open interest', value: ready ? (oi > 0 ? fmtUsd(oi) : '—') : null },
  ];

  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-[8%] h-[34rem] w-[34rem] rounded-full bg-brand/[0.045] blur-[120px]" />
        <div className="footer-grid absolute inset-0 opacity-70" />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-bg" />
      </div>

      <div className="relative mx-auto grid max-w-[1280px] items-center gap-12 px-4 pb-16 pt-6 sm:px-6 sm:pb-24 sm:pt-12 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:pt-16">
        <div className="hero-stagger text-center lg:text-left">

          <h1 id="hero-title" className="hero-stagger-item text-[2.3rem] font-semibold leading-[1.05] tracking-[-0.04em] sm:text-5xl lg:text-[3.35rem] xl:text-[3.85rem]">
            Trade stocks, indices, commodities and crypto.
            <span className="mt-1 block text-white/40">One perpetual terminal.</span>
          </h1>

          <p className="hero-stagger-item mx-auto mt-6 max-w-xl text-base leading-relaxed text-text-muted sm:text-lg lg:mx-0">
            Go long or short {ready ? <>on <span className="text-white">{markets.length} markets</span></> : 'across asset classes'}
            {maxLev > 0 && <> with up to <span className="text-white">{maxLev}× leverage</span> on select markets</>}, from a fast,
            keyboard-friendly terminal. Execution, margin and funding run on Polymarket Perps.
          </p>

          <div className="hero-stagger-item mt-8 flex flex-col items-center gap-3 sm:flex-row lg:justify-start sm:justify-center">
            <Link
              href={tradeHref}
              className="group btn-primary-shine inline-flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-[var(--radius-control)] bg-brand px-8 text-[15px] font-semibold text-black shadow-[0_10px_40px_-12px_rgba(201,255,51,0.7)] transition-all hover:brightness-105 active:scale-[0.98] sm:w-auto focus-ring"
            >
              Launch app
              <ArrowUpRight aria-hidden="true" size={17} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/markets"
              className="inline-flex h-12 w-full max-w-xs items-center justify-center rounded-[var(--radius-control)] border border-white/[0.14] px-7 text-[15px] font-medium text-white transition-colors hover:bg-white/[0.06] sm:w-auto focus-ring"
            >
              Explore markets
            </Link>
          </div>
          <p className="hero-stagger-item mt-3 text-xs text-text-dim">Browse without a wallet. Connect when you are ready to place an order.</p>

          <dl className="hero-stagger-item mx-auto mt-10 grid max-w-md grid-cols-3 gap-4 border-t border-white/[0.07] pt-6 lg:mx-0">
            {proof.map((p) => (
              <div key={p.label}>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim">{p.label}</dt>
                <dd className="mt-1 font-data text-lg font-semibold tabular-nums sm:text-xl">{p.value ?? <Skeleton className="mx-auto mt-1 h-5 w-14 lg:mx-0" />}</dd>
              </div>
            ))}
          </dl>
          <div className="hero-stagger-item mt-4 flex justify-center lg:justify-start"><FeedStatusPill /></div>
        </div>

        <div className="hero-stagger-item mx-auto w-full max-w-[560px] lg:max-w-none">
          {active ? (
            <HeroShowcase markets={showcaseMarkets} active={active} onSelect={onSelect} orderbook={orderbook} candles={candles} compact={compact} />
          ) : (
            <div className="terminal-panel space-y-3 p-4" aria-busy="true" aria-label="Loading market preview">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-10 w-48" />
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
