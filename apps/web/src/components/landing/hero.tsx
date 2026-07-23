'use client';

import Link from 'next/link';
import { ArrowRight, Wallet, LineChart, Zap } from 'lucide-react';
import type { Market, OrderBook, Candle } from '@polyperp/shared';
import { FUNDING_INTERVAL_HOURS, SETTLEMENT_ASSET } from '@polyperp/shared';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BRAND } from '@/lib/brand';
import { Button } from '@/components/ui/button';
import { MeshBackground } from './graphics/mesh-background';
import { AuroraBackground } from './graphics/aurora-background';
import { HeroTerminal } from './graphics/hero-terminal';
import { BrandMark } from '@/components/brand/logo';

export function LandingHero({
  markets,
  orderbook,
  candles = [],
}: {
  markets: Market[];
  orderbook?: OrderBook | null;
  candles?: Candle[];
}) {
  const featured = findFeaturedMarket(markets) ?? markets[0];
  const tradeHref = featured ? `/trade/${featured.id}` : DEFAULT_TRADE_HREF;
  const maxLeverage = markets.length ? Math.max(...markets.map((m) => m.maxLeverage)) : 20;

  return (
    <section className="relative min-h-0 sm:min-h-[calc(100dvh-3.5rem)] flex flex-col justify-center overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.2]" />
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-brand/[0.07] blur-[120px] rounded-full pointer-events-none" />
      <MeshBackground />
      <AuroraBackground />

      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-10 sm:py-16 md:py-20 w-full">
        <div className="grid lg:grid-cols-2 gap-8 lg:gap-16 xl:gap-20 items-center">
          {/* Copy first on mobile — no Reveal animations (prevents blink) */}
          <div className="order-1 text-center lg:text-left">
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 mb-4">
              {['Polygon', SETTLEMENT_ASSET, `${FUNDING_INTERVAL_HOURS}h funding`, `${maxLeverage}x max`].map((pill) => (
                <span key={pill} className="px-2.5 py-1 rounded-full text-xs uppercase tracking-wider border border-border/80 bg-surface/60 text-text-dim">
                  {pill}
                </span>
              ))}
            </div>

            <BrandMark size="md" href={null} priority className="justify-center lg:justify-start mb-4" />

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight leading-snug">
              Perpetual futures,{' '}
              <span className="text-gradient">institutional grade</span>
            </h1>

            <p className="mt-4 text-sm sm:text-base text-text-muted max-w-xl mx-auto lg:mx-0 leading-relaxed">
              {BRAND.description}
              {markets.length > 0 && (
                <span className="text-white/80"> {markets.length} markets live.</span>
              )}
            </p>

            <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row flex-wrap items-center justify-center lg:justify-start gap-3">
              <Link href={tradeHref} className="w-full sm:w-auto">
                <Button size="md" className="group w-full sm:w-auto sm:px-6 shadow-[0_0_40px_-8px_rgba(201,255,51,0.25)] ring-1 ring-brand/20 sm:text-base sm:py-3">
                  Open terminal
                  <ArrowRight size={16} className="group-hover:translate-x-0.5 transition-transform" />
                </Button>
              </Link>
              <Link href="/markets" className="w-full sm:w-auto">
                <Button variant="secondary" size="md" className="w-full sm:w-auto sm:px-6 sm:text-base sm:py-3">
                  Explore markets
                </Button>
              </Link>
            </div>

            <div className="mt-6 sm:mt-8 flex flex-wrap items-center justify-center lg:justify-start gap-4 sm:gap-6 text-xs text-text-dim">
              <span className="flex items-center gap-1.5"><Zap size={14} className="text-brand" /> CLOB matching</span>
              <span className="flex items-center gap-1.5"><LineChart size={14} className="text-brand" /> Live funding</span>
              <span className="flex items-center gap-1.5"><Wallet size={14} className="text-brand" /> Wallet-native</span>
            </div>
          </div>

          <div className="order-2">
            <div className="relative w-full max-w-[540px] mx-auto lg:mx-0 lg:ml-auto min-h-[280px] sm:min-h-[320px]">
              {featured ? (
                <HeroTerminal market={featured} orderbook={orderbook} candles={candles} />
              ) : (
                <div className="glass gradient-border rounded-2xl overflow-hidden h-full min-h-[280px] sm:min-h-[320px] flex items-center justify-center">
                  <p className="text-sm text-text-dim">Loading markets…</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
