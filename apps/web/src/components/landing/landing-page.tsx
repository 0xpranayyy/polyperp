'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { OrderBook, Candle, AssetClass } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { LandingHero } from './hero';
import { LandingTicker } from './ticker';
import { HowItWorks } from './how-it-works';
import { FeatureSections } from './feature-sections';
import { AssetBento } from './asset-bento';
import { MarketsPreview } from './markets-preview';
import { LandingFaq } from './faq';
import { LandingFooter } from './footer';
import { Reveal } from './reveal';
import { CountUp } from './count-up';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';

function compactUsd(n: number): { value: number; prefix: string; suffix: string; decimals: number } {
  if (n >= 1e9) return { value: n / 1e9, prefix: '$', suffix: 'B', decimals: 2 };
  if (n >= 1e6) return { value: n / 1e6, prefix: '$', suffix: 'M', decimals: 2 };
  if (n >= 1e3) return { value: n / 1e3, prefix: '$', suffix: 'K', decimals: 1 };
  return { value: n, prefix: '$', suffix: '', decimals: 0 };
}

function LiveStats({ markets }: { markets: ReturnType<typeof useStore.getState>['markets'] }) {
  const totalVolume = markets.reduce((s, m) => s + m.volume24h, 0);
  const totalOI = markets.reduce((s, m) => s + m.openInterest * m.markPrice, 0);
  const maxLeverage = markets.length ? Math.max(...markets.map((m) => m.maxLeverage)) : 0;
  const vol = compactUsd(totalVolume);
  const oi = compactUsd(totalOI);

  const stats = [
    { label: '24h volume', ...vol, animate: true },
    { label: 'Open interest', ...oi, animate: true },
    { label: 'Markets', value: markets.length, prefix: '', suffix: '', decimals: 0, animate: true },
    { label: 'Max leverage', value: maxLeverage, prefix: '', suffix: maxLeverage ? 'x' : '', decimals: 0, animate: false },
  ];

  return (
    <section className="relative border-b border-border/60 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-r from-brand/[0.04] via-transparent to-green/[0.03]" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {stats.map((stat, i) => (
            <Reveal key={stat.label} delay={i * 80}>
              <div className="glass gradient-border rounded-2xl px-4 sm:px-6 py-5 sm:py-7 h-full hover:bg-white/[0.02] transition-colors">
                <p className="text-[10px] uppercase tracking-[0.15em] text-text-dim mb-2">{stat.label}</p>
                <p className="text-2xl sm:text-3xl md:text-4xl font-semibold tabular-nums tracking-tight">
                  {stat.animate ? (
                    <CountUp
                      value={stat.value}
                      decimals={stat.decimals}
                      prefix={stat.prefix}
                      suffix={stat.suffix}
                    />
                  ) : (
                    <>
                      {stat.prefix}
                      {stat.value || '—'}
                      {stat.suffix}
                    </>
                  )}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function CtaBanner() {
  return (
    <section className="relative border-t border-border/60 overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.12]" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[240px] bg-brand/[0.06] blur-[100px] rounded-full" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-20 sm:py-28 text-center">
        <Reveal>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-semibold tracking-tight mb-4">
            Ready when you are
          </h2>
          <p className="text-text-muted text-base sm:text-lg max-w-md mx-auto mb-8">
            Open the terminal, pick a market, connect only when you trade.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href={DEFAULT_TRADE_HREF}
              className="w-full sm:w-auto inline-flex items-center justify-center px-8 py-3.5 text-base font-medium rounded-full bg-white text-black hover:bg-neutral-200 transition-all hover:scale-[1.02] shadow-[0_0_30px_-5px_rgba(255,255,255,0.2)]"
            >
              Open terminal
            </Link>
            <Link
              href="/markets"
              className="w-full sm:w-auto inline-flex items-center justify-center px-8 py-3.5 text-base font-medium rounded-full glass gradient-border hover:bg-white/[0.04] transition-all"
            >
              All markets
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

async function fetchCandlesForMarkets(ids: string[]) {
  const result: Record<string, Candle[]> = {};
  for (const id of ids) {
    try {
      result[id] = await api.getCandles(id);
    } catch {
      result[id] = [];
    }
  }
  return result;
}

function candleMarketIds(markets: ReturnType<typeof useStore.getState>['markets']) {
  const featured = findFeaturedMarket(markets);
  const classes: AssetClass[] = ['crypto', 'equity', 'index', 'commodity'];
  const classLeads = classes
    .map((ac) => markets.find((m) => m.assetClass === ac)?.id)
    .filter((id): id is string => !!id);
  return [...new Set([featured?.id ?? '6', ...classLeads])];
}

export function LandingPage() {
  const { markets } = useStore();
  const [orderbook, setOrderbook] = useState<OrderBook | null>(null);
  const [health, setHealth] = useState({ insuranceFund: 0, restingOrders: 0 });
  const [candlesByMarket, setCandlesByMarket] = useState<Record<string, Candle[]>>({});

  useEffect(() => {
    if (markets.length === 0) return;
    const featured = findFeaturedMarket(markets);
    const featuredId = featured?.id ?? '6';

    const loadAux = () => {
      api.getOrderBook(featuredId).then(setOrderbook).catch(() => setOrderbook(null));
      api.getHealth().then(setHealth).catch(() => {});
    };

    loadAux();
    const interval = setInterval(loadAux, 30_000);
    return () => clearInterval(interval);
  }, [markets]);

  useEffect(() => {
    if (markets.length === 0) return;
    const ids = candleMarketIds(markets);
    let cancelled = false;

    fetchCandlesForMarkets(ids).then((data) => {
      if (!cancelled) setCandlesByMarket(data);
    });

    const interval = setInterval(() => {
      fetchCandlesForMarkets(ids).then((data) => {
        if (!cancelled) setCandlesByMarket(data);
      });
    }, 120_000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [markets]);

  const featured = findFeaturedMarket(markets);
  const btcCandles = candlesByMarket[featured?.id ?? ''] ?? [];
  const hasMarkets = markets.length > 0;

  return (
    <div className="overflow-x-hidden">
      <LandingHero markets={markets} orderbook={orderbook} candles={btcCandles} />
      {hasMarkets && <LandingTicker markets={markets} />}
      {hasMarkets && <LiveStats markets={markets} />}
      <HowItWorks />
      {hasMarkets && <AssetBento markets={markets} candlesByMarket={candlesByMarket} />}
      <FeatureSections
        market={featured}
        orderbook={orderbook}
        insuranceFund={health.insuranceFund}
        restingOrders={health.restingOrders}
      />
      {hasMarkets && <MarketsPreview markets={markets} candlesByMarket={candlesByMarket} />}
      <LandingFaq />
      <CtaBanner />
      <LandingFooter />
    </div>
  );
}
