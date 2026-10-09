'use client';

import { useEffect, useRef } from 'react';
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

  const known = markets.filter((m) => m.openPrice24h != null && Number.isFinite(m.change24h));
  const up = known.filter((m) => m.change24h >= 0).length;
  const down = known.length - up;

  // The terminal frame starts tilted back and settles flat as it scrolls into view.
  const tiltRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tiltRef.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // 0 when the frame's top is at the bottom of the screen, 1 once it reaches 35% from the top.
      const p = Math.min(1, Math.max(0, (vh - r.top) / (vh * 0.65)));
      const eased = 1 - Math.pow(1 - p, 3);
      el.style.transform = `perspective(1800px) rotateX(${(1 - eased) * 12}deg) scale(${0.955 + eased * 0.045})`;
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const figures = [
    { label: 'markets', value: ready ? String(markets.length) : null },
    { label: '24h volume', value: ready ? (volume > 0 ? fmtUsd(volume) : '—') : null },
    { label: 'open interest', value: ready ? (oi > 0 ? fmtUsd(oi) : '—') : null },
  ];

  return (
    <section aria-labelledby="hero-title" className="relative">
      <div className="mx-auto max-w-[1240px] px-4 pb-20 pt-8 sm:px-8 sm:pb-28 sm:pt-16 lg:pt-20">
        <div className="hero-stagger-item mx-auto max-w-[1060px] text-center">
          <h1 id="hero-title" className="text-balance text-[2.4rem] font-semibold leading-[1.02] tracking-[-0.05em] sm:text-[3.6rem] lg:text-[4.5rem]">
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

          {known.length > 0 && (
            <div className="mx-auto mt-5 flex max-w-[360px] items-center gap-3 text-[12px] text-white/40">
              <span className="font-data tabular-nums text-red/80">{down} down</span>
              <span className="flex h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]"
                role="img" aria-label={`Market breadth over 24 hours: ${down} markets down, ${up} up`}>
                <span className="h-full bg-red/80" style={{ width: `${(down / known.length) * 100}%` }} />
                <span className="h-full flex-1 bg-green/80" />
              </span>
              <span className="font-data tabular-nums text-green/80">{up} up</span>
            </div>
          )}
        </div>

        <div ref={tiltRef} className="hero-stagger-item mx-auto mt-14 origin-top will-change-transform sm:mt-16">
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
