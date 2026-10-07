'use client';

import Link from 'next/link';
import { Spinner } from '@/components/ui';
import { useCallback, useMemo, useState } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import clsx from 'clsx';
import type { Market, OrderBook, Candle } from '@polyperp/shared';
import { SETTLEMENT_ASSET } from '@polyperp/shared';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { useIsMobile } from '@/hooks/use-media-query';
import { HeroBentoGrid } from './graphics/hero-bento-grid';
import { RotatingMarketSymbol } from './rotating-market-symbol';
import { HeroMarketChips } from './hero-market-chips';
import { AuroraBackground } from './graphics/aurora-background';

function fmtPrice(n: number, decimals = 2) {
  return n.toLocaleString(undefined, { maximumFractionDigits: Math.min(Math.max(decimals, 2), 8) });
}

export function LandingHero({
  markets,
  orderbook,
  candles = [],
}: {
  markets: Market[];
  orderbook?: OrderBook | null;
  candles?: Candle[];
}) {
  const isMobile = useIsMobile();
  const fallback = findFeaturedMarket(markets) ?? markets[0];
  const [activeMarketId, setActiveMarketId] = useState<string | null>(fallback?.id ?? null);

  const activeMarket = useMemo(
    () => markets.find((m) => m.id === activeMarketId) ?? fallback,
    [markets, activeMarketId, fallback],
  );

  const onMarketChange = useCallback((m: Market | null) => {
    if (m) setActiveMarketId(m.id);
  }, []);

  const onChipSelect = useCallback((m: Market) => {
    setActiveMarketId(m.id);
  }, []);

  const maxLeverage = markets.length ? Math.max(...markets.map((m) => m.maxLeverage ?? 0)) : 0;
  const tradeHref = activeMarket ? `/trade/${activeMarket.id}` : DEFAULT_TRADE_HREF;
  const change = activeMarket?.change24h ?? 0;
  const up = change >= 0;

  return (
    <section className="relative flex flex-col overflow-hidden pt-2 sm:pt-6 pb-6 sm:pb-10">
      <div className="absolute inset-0 landing-spotlight pointer-events-none" />
      <AuroraBackground />
      <div className="absolute inset-0 dot-grid-fine opacity-[0.28] pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-b from-white/[0.03] via-transparent to-bg pointer-events-none" />

      <div className="relative max-w-[1200px] mx-auto px-4 sm:px-6 w-full text-center flex-1 flex flex-col">
        <div className="hero-stagger flex-1 flex flex-col justify-center">
          <p className="hero-stagger-item inline-flex items-center gap-2 px-3.5 py-1.5 mb-5 sm:mb-7 rounded-full border border-white/[0.08] bg-white/[0.04] backdrop-blur-sm text-micro sm:text-label uppercase tracking-[0.14em] text-text-muted mx-auto">
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand opacity-40" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-brand" />
            </span>
            Powered by Polymarket Perps
          </p>

          <h1 className="hero-stagger-item text-[1.65rem] sm:text-4xl md:text-[2.75rem] lg:text-[3.25rem] font-semibold tracking-[-0.035em] leading-[1.14] max-w-4xl mx-auto px-1">
            <span className="block whitespace-nowrap">
              {activeMarket?.symbol ? (
                <>Trade{' '}
                  <RotatingMarketSymbol
                    markets={markets}
                    activeMarketId={activeMarketId}
                    onMarketChange={onMarketChange}
                  />{' '}perps</>
              ) : 'Trade perpetual markets'}
            </span>
            <span className="block">
              with <span className="text-green font-medium">{SETTLEMENT_ASSET}</span> collateral
            </span>
          </h1>

          {activeMarket && activeMarket.markPrice > 0 && markets.length > 0 && (
            <div className="hero-stagger-item mt-4 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
              <span className="text-xl sm:text-2xl font-semibold tabular-nums tracking-tight">
                ${fmtPrice(activeMarket.markPrice, activeMarket.priceDecimals)}
              </span>
              {activeMarket.openPrice24h && activeMarket.openPrice24h > 0 && <span
                className={clsx(
                  'text-xs sm:text-sm font-medium tabular-nums px-2.5 py-1 rounded-full border',
                  up ? 'text-green bg-green/10 border-green/25' : 'text-red bg-red/10 border-red/25',
                )}
              >
                {up ? '+' : ''}{change.toFixed(2)}%
              </span>}
              <span className="hidden sm:inline text-micro uppercase tracking-widest text-text-dim">
                Mark price
              </span>
            </div>
          )}

          <p className="hero-stagger-item mt-4 sm:mt-5 text-sm sm:text-base md:text-lg text-text-muted max-w-2xl mx-auto leading-relaxed px-1">
            Perpetual markets have no expiry. Review each instrument’s mark and index prices, funding interval, order book, and trading limits in the terminal.
          </p>

          <div className="hero-stagger-item mt-7 sm:mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href={tradeHref}
              className="group btn-primary-shine inline-flex items-center justify-center gap-2 min-h-[48px] px-8 sm:px-10 text-sm sm:text-base font-semibold rounded-[var(--radius-control)] bg-brand text-bg hover:brightness-105 active:scale-[0.98] transition-all duration-300 w-full sm:w-auto max-w-xs shadow-[0_8px_30px_-14px_rgba(201,255,51,0.75)]"
            >
              Open terminal
              <ArrowUpRight aria-hidden="true" size={17} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/markets"
              className="inline-flex items-center justify-center min-h-[48px] px-6 text-sm font-medium rounded-full border border-white/[0.12] text-text-muted hover:text-white hover:border-white/[0.22] hover:bg-white/[0.04] transition-all duration-300 w-full sm:w-auto max-w-xs"
            >
              Explore markets
            </Link>
          </div>

          <p className="hero-stagger-item mt-3 text-xs sm:text-sm text-text-muted">
            Connect your wallet in the terminal when you’re ready to place an order.
          </p>

          {markets.length > 0 && (
            <div className="hero-stagger-item">
              <HeroMarketChips
                markets={markets}
                activeId={activeMarketId}
                onSelect={onChipSelect}
              />
            </div>
          )}
        </div>

        {markets.length > 0 && (
          <HeroBentoGrid
            markets={markets}
            featured={activeMarket}
            orderbook={orderbook}
            candles={candles}
            maxLeverage={maxLeverage}
            compact={isMobile}
          />
        )}

        {markets.length === 0 && (
          <div className="mt-12 flex flex-col items-center gap-4 hero-stagger-item max-w-sm mx-auto">
            <div className="relative w-10 h-10">
              <div className="absolute inset-0 rounded-full border-2 border-brand/20" />
              <Spinner size="lg" tone="brand" className="absolute inset-0" />
            </div>
            <p className="text-sm text-text-dim">Connecting to Polymarket markets…</p>
            <Link
              href={DEFAULT_TRADE_HREF}
              className="text-sm text-brand hover:underline"
            >
              Open The Terminal anyway →
            </Link>
          </div>
        )}

        {markets.length > 0 && (
          <div className="hidden sm:flex justify-center mt-8 pb-2 animate-bounce-subtle" aria-hidden>
            <ChevronDown aria-hidden="true" size={20} className="text-text-dim" />
          </div>
        )}
      </div>
    </section>
  );
}
