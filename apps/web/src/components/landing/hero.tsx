'use client';

import Link from 'next/link';
import { ArrowRight, Wallet, LineChart, Zap, Shield } from 'lucide-react';
import type { Market, OrderBook, Candle } from '@polyperp/shared';
import { FUNDING_INTERVAL_HOURS, SETTLEMENT_ASSET } from '@polyperp/shared';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BRAND } from '@/lib/brand';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-media-query';
import { MeshBackground } from './graphics/mesh-background';
import { AuroraBackground } from './graphics/aurora-background';
import { HeroTerminal } from './graphics/hero-terminal';

const FEATURES = [
  { icon: Zap, label: 'CLOB matching' },
  { icon: LineChart, label: 'Live funding' },
  { icon: Wallet, label: 'Wallet-native' },
  { icon: Shield, label: 'On-chain collateral' },
];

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
  const featured = findFeaturedMarket(markets) ?? markets[0];
  const tradeHref = featured ? `/trade/${featured.id}` : DEFAULT_TRADE_HREF;
  const maxLeverage = markets.length ? Math.max(...markets.map((m) => m.maxLeverage)) : 20;

  return (
    <section className="relative min-h-0 lg:min-h-[calc(100dvh-3.5rem)] flex flex-col justify-center overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.08] md:opacity-[0.14]" />
      <div className="absolute inset-0 landing-spotlight pointer-events-none" />
      {!isMobile && (
        <>
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[min(900px,100vw)] h-[420px] bg-brand/[0.05] blur-[140px] rounded-full pointer-events-none" />
          <MeshBackground />
          <AuroraBackground />
        </>
      )}

      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-8 sm:py-12 md:py-16 lg:py-24 w-full">
        <div className="grid lg:grid-cols-[1fr_1.05fr] gap-8 lg:gap-14 xl:gap-20 items-center">
          <div className="order-1 text-center lg:text-left max-w-xl lg:max-w-none mx-auto lg:mx-0">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-brand/25 bg-brand/[0.06] text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-brand/90 mb-4 sm:mb-6">
              <span className="inline-flex rounded-full h-2 w-2 bg-brand shrink-0" aria-hidden />
              Polymarket Perps · Live
            </div>

            <h1 className="text-[1.75rem] leading-[1.12] sm:text-5xl lg:text-[3.25rem] xl:text-[3.75rem] font-semibold tracking-[-0.035em] sm:leading-[1.08]">
              Perpetual futures,
              <br />
              <span className="text-gradient-brand">built for speed</span>
            </h1>

            <p className="mt-4 sm:mt-6 text-sm sm:text-lg text-text-muted max-w-lg mx-auto lg:mx-0 leading-relaxed">
              {BRAND.description}
              {markets.length > 0 && (
                <span className="block mt-2 text-white/70 text-xs sm:text-base">
                  {markets.length} markets · up to {maxLeverage}x · {SETTLEMENT_ASSET}
                </span>
              )}
            </p>

            <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3">
              <Link href={tradeHref} className="w-full sm:w-auto">
                <Button
                  size="md"
                  className="group w-full min-h-[48px] sm:min-h-0 sm:w-auto sm:px-8 sm:py-3.5 sm:text-base shadow-[0_0_48px_-10px_rgba(201,255,51,0.35)] ring-1 ring-brand/30"
                >
                  Start trading
                  <ArrowRight size={17} className="group-hover:translate-x-0.5 transition-transform" />
                </Button>
              </Link>
              <Link href="/markets" className="w-full sm:w-auto">
                <Button variant="secondary" size="md" className="w-full min-h-[48px] sm:min-h-0 sm:w-auto sm:px-8 sm:py-3.5 sm:text-base border-white/10">
                  Browse markets
                </Button>
              </Link>
            </div>

            <div className="mt-6 sm:mt-8 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-x-6 sm:gap-y-3 text-xs text-text-muted lg:justify-start">
              {FEATURES.map(({ icon: Icon, label }) => (
                <span key={label} className="flex items-center gap-2 justify-center sm:justify-start">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 border border-brand/15">
                    <Icon size={14} className="text-brand" />
                  </span>
                  <span className="truncate">{label}</span>
                </span>
              ))}
            </div>

            <div className="mt-4 sm:mt-6 flex flex-wrap items-center justify-center lg:justify-start gap-1.5 sm:gap-2">
              {['Polygon', SETTLEMENT_ASSET, `${FUNDING_INTERVAL_HOURS}h funding`, `${maxLeverage}x max`].map((pill) => (
                <span
                  key={pill}
                  className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md text-[9px] sm:text-[10px] uppercase tracking-wider border border-white/[0.08] bg-white/[0.03] text-text-dim"
                >
                  {pill}
                </span>
              ))}
            </div>
          </div>

          <div className="order-2 w-full">
            <div className="relative w-full max-w-[560px] mx-auto lg:mr-0 lg:ml-auto">
              {featured ? (
                <HeroTerminal market={featured} orderbook={orderbook} candles={candles} compact={isMobile} />
              ) : (
                <div className="glass gradient-border rounded-2xl overflow-hidden min-h-[240px] sm:min-h-[360px] flex items-center justify-center">
                  <div className="flex flex-col items-center gap-3">
                    <div className="w-8 h-8 rounded-full border-2 border-brand/30 border-t-brand animate-spin" />
                    <p className="text-sm text-text-dim">Loading markets…</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
