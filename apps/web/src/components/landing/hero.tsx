'use client';

import Link from 'next/link';
import { ArrowRight, Wallet, LineChart, Zap } from 'lucide-react';
import type { Market, OrderBook, Candle } from '@polyperp/shared';
import { FUNDING_INTERVAL_HOURS, SETTLEMENT_ASSET } from '@polyperp/shared';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BRAND } from '@/lib/brand';
import { Button } from '@/components/ui/button';
import { Reveal } from './reveal';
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
    <section className="relative min-h-[calc(100dvh-3.5rem)] flex flex-col justify-center overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.2]" />
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-brand/[0.07] blur-[120px] rounded-full pointer-events-none" />
      <MeshBackground />
      <AuroraBackground />

      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-14 sm:py-20 md:py-24 w-full">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 xl:gap-20 items-center">
          <div className="order-2 lg:order-1 text-center lg:text-left">
            <Reveal>
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 mb-6">
                {['Polygon', SETTLEMENT_ASSET, `${FUNDING_INTERVAL_HOURS}h funding`, `${maxLeverage}x max`].map((pill) => (
                  <span key={pill} className="px-2.5 py-1 rounded-full text-[10px] uppercase tracking-wider border border-border/80 bg-surface/60 text-text-dim">
                    {pill}
                  </span>
                ))}
              </div>
            </Reveal>

            <Reveal delay={60}>
              <BrandMark size="lg" href={null} priority className="justify-center lg:justify-start mb-5" />
            </Reveal>

            <Reveal delay={120}>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl xl:text-[3.25rem] font-semibold tracking-tight leading-[1.08]">
                Perpetual futures,{' '}
                <span className="text-gradient">institutional grade</span>
              </h1>
            </Reveal>

            <Reveal delay={180}>
              <p className="mt-5 text-base sm:text-lg text-text-muted max-w-xl mx-auto lg:mx-0 leading-relaxed">
                {BRAND.description}
                {markets.length > 0 && (
                  <span className="text-white/80"> {markets.length} markets live now.</span>
                )}
              </p>
            </Reveal>

            <Reveal delay={240}>
              <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row flex-wrap items-center justify-center lg:justify-start gap-3">
                <Link href={tradeHref} className="w-full sm:w-auto">
                  <Button size="lg" className="group w-full sm:w-auto px-8 shadow-[0_0_40px_-8px_rgba(201,255,51,0.35)] ring-1 ring-brand/20">
                    Open terminal
                    <ArrowRight size={16} className="group-hover:translate-x-0.5 transition-transform" />
                  </Button>
                </Link>
                <Link href="/markets" className="w-full sm:w-auto">
                  <Button variant="secondary" size="lg" className="w-full sm:w-auto px-8">
                    Explore markets
                  </Button>
                </Link>
              </div>
            </Reveal>

            <Reveal delay={300}>
              <div className="mt-10 flex flex-wrap items-center justify-center lg:justify-start gap-6 text-xs text-text-dim">
                <span className="flex items-center gap-1.5"><Zap size={14} className="text-brand" /> CLOB matching</span>
                <span className="flex items-center gap-1.5"><LineChart size={14} className="text-brand" /> Live funding</span>
                <span className="flex items-center gap-1.5"><Wallet size={14} className="text-brand" /> Wallet-native</span>
              </div>
            </Reveal>
          </div>

          <div className="order-1 lg:order-2">
            <Reveal delay={100}>
              <HeroTerminal market={featured} orderbook={orderbook} candles={candles} />
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
