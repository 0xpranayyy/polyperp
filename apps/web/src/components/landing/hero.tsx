'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { Market, OrderBook, Candle } from '@polyperp/shared';
import { FUNDING_INTERVAL_HOURS, SETTLEMENT_ASSET } from '@polyperp/shared';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { Button } from '@/components/ui/button';
import { WalletConnectButton } from '@/components/wallet-connect-button';
import { Reveal } from './reveal';
import { MeshBackground } from './graphics/mesh-background';
import { AuroraBackground } from './graphics/aurora-background';
import { HeroTerminal } from './graphics/hero-terminal';

export function LandingHero({
  markets,
  orderbook,
  candles = [],
}: {
  markets: Market[];
  orderbook?: OrderBook | null;
  candles?: Candle[];
}) {
  const btc = findFeaturedMarket(markets) ?? markets[0];
  const tradeHref = btc ? `/trade/${btc.id}` : DEFAULT_TRADE_HREF;
  const maxLeverage = markets.length ? Math.max(...markets.map((m) => m.maxLeverage)) : null;

  return (
    <section className="relative min-h-[calc(100dvh-3.5rem)] flex flex-col justify-center overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.25]" />
      <MeshBackground />
      <AuroraBackground />

      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-16 sm:py-20 md:py-28 w-full">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 xl:gap-20 items-center">
          <div className="order-2 lg:order-1 text-center lg:text-left">
            <Reveal>
              <p className="text-[10px] sm:text-xs text-text-dim uppercase tracking-[0.2em] mb-6 sm:mb-8">
                CLOB · {SETTLEMENT_ASSET} · {FUNDING_INTERVAL_HOURS}h funding
              </p>
            </Reveal>

            <Reveal delay={80}>
              <h1 className="text-[clamp(2.5rem,8vw,5.25rem)] font-semibold leading-[0.95] tracking-[-0.04em]">
                Perp
                <span className="text-white/25">Market</span>
              </h1>
            </Reveal>

            <Reveal delay={160}>
              <p className="mt-5 sm:mt-8 text-base sm:text-lg text-text-muted max-w-xl mx-auto lg:mx-0 leading-relaxed">
                {markets.length} perpetual markets across crypto, equities, indices, and
                commodities. Limit and market orders on a central limit order book.
              </p>
            </Reveal>

            <Reveal delay={240}>
              <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row flex-wrap items-center justify-center lg:justify-start gap-3 sm:gap-4">
                <Link href="/markets" className="w-full sm:w-auto">
                  <Button size="lg" className="group w-full sm:w-auto px-8 shadow-[0_0_30px_-5px_rgba(255,255,255,0.25)]">
                    Markets
                    <ArrowRight size={16} className="group-hover:translate-x-0.5 transition-transform" />
                  </Button>
                </Link>
                <Link href={tradeHref} className="w-full sm:w-auto">
                  <Button variant="secondary" size="lg" className="w-full sm:w-auto px-8">
                    Trade
                  </Button>
                </Link>
                <div className="hidden sm:block">
                  <WalletConnectButton />
                </div>
              </div>
            </Reveal>

            <Reveal delay={320}>
              <div className="mt-12 sm:mt-16 grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-px sm:bg-border/60 sm:rounded-2xl sm:overflow-hidden sm:border sm:border-border/60 max-w-xl mx-auto lg:mx-0">
                {[
                  { label: 'Markets', value: String(markets.length) },
                  { label: 'Max leverage', value: maxLeverage ? `${maxLeverage}x` : '—' },
                  { label: 'Collateral', value: SETTLEMENT_ASSET },
                  { label: 'Funding', value: `${FUNDING_INTERVAL_HOURS}h` },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="glass gradient-border rounded-xl sm:rounded-none px-3 sm:px-5 py-3 sm:py-4 sm:bg-surface/80 sm:border-0"
                  >
                    <p className="text-[8px] sm:text-[10px] uppercase tracking-[0.15em] text-text-dim mb-0.5 sm:mb-1">{stat.label}</p>
                    <p className="text-base sm:text-xl font-semibold tabular-nums">{stat.value}</p>
                  </div>
                ))}
              </div>
            </Reveal>
          </div>

          <div className="order-1 lg:order-2">
            <Reveal delay={120}>
              {btc && (
                <HeroTerminal market={btc} orderbook={orderbook} candles={candles} />
              )}
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
