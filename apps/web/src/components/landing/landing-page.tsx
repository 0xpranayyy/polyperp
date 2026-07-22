'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { OrderBook, Candle, AssetClass } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { LandingHero } from './hero';
import { LandingTicker } from './ticker';
import { FeatureSections } from './feature-sections';
import { AssetBento } from './asset-bento';
import { MarketsPreview } from './markets-preview';
import { LandingFaq } from './faq';
import { LandingFooter } from './footer';
import { Reveal } from './reveal';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';

function fmtUsd(n: number) {
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function LiveStats({ markets }: { markets: ReturnType<typeof useStore.getState>['markets'] }) {
  const totalVolume = markets.reduce((s, m) => s + m.volume24h, 0);
  const totalOI = markets.reduce((s, m) => s + m.openInterest, 0);
  const maxLeverage = markets.length ? Math.max(...markets.map((m) => m.maxLeverage)) : 0;

  const stats = [
    { label: '24h volume', value: fmtUsd(totalVolume) },
    { label: 'Open interest', value: fmtUsd(totalOI) },
    { label: 'Markets', value: String(markets.length) },
    { label: 'Max leverage', value: maxLeverage ? `${maxLeverage}x` : '—' },
  ];

  return (
    <section className="relative border-y border-border/60 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-r from-green/[0.03] via-transparent to-violet-500/[0.03]" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {stats.map((stat, i) => (
            <Reveal key={stat.label} delay={i * 80}>
              <div className="glass gradient-border rounded-xl sm:rounded-2xl px-4 sm:px-6 py-5 sm:py-6 h-full">
                <p className="text-[9px] sm:text-[10px] uppercase tracking-[0.15em] text-text-dim mb-2">{stat.label}</p>
                <p className="text-2xl sm:text-3xl md:text-4xl font-semibold tabular-nums tracking-tight">
                  {stat.value}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
        <p className="text-[10px] text-text-dim mt-6 sm:mt-8 text-center sm:text-left">
          Live data from Polymarket Perps mainnet
        </p>
      </div>
    </section>
  );
}

function CtaBanner() {
  return (
    <section className="relative border-t border-border/60 overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.15]" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(500px,90vw)] h-[180px] bg-white/[0.03] blur-[80px] rounded-full" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-16 sm:py-24 md:py-32 text-center">
        <Reveal>
          <h2 className="text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight mb-4 sm:mb-6">
            Connect wallet to trade
          </h2>
          <p className="text-text-muted text-base sm:text-lg max-w-lg mx-auto mb-8 sm:mb-10 px-2">
            Sign in with your wallet, deposit pUSD, and place orders from the trading terminal.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
            <Link
              href="/auth/login"
              className="w-full sm:w-auto inline-flex items-center justify-center px-8 py-3 text-base font-medium rounded-full bg-white text-black hover:bg-neutral-200 transition-all hover:scale-[1.02]"
            >
              Connect wallet
            </Link>
            <Link
              href="/markets"
              className="w-full sm:w-auto inline-flex items-center justify-center px-8 py-3 text-base font-medium rounded-full glass gradient-border hover:bg-white/[0.05] transition-all hover:scale-[1.02]"
            >
              View markets
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

async function fetchCandlesForMarkets(ids: string[]) {
  const result: Record<string, Candle[]> = {};
  // Sequential fetches to avoid Polymarket klines rate limits
  for (const id of ids) {
    try {
      result[id] = await api.getCandles(id);
    } catch {
      result[id] = [];
    }
  }
  return result;
}

/** Featured + one lead per asset class + markets preview cards */
function candleMarketIds(markets: ReturnType<typeof useStore.getState>['markets']) {
  const featured = findFeaturedMarket(markets);
  const classes: AssetClass[] = ['crypto', 'equity', 'index', 'commodity'];
  const classLeads = classes
    .map((ac) => markets.find((m) => m.assetClass === ac)?.id)
    .filter((id): id is string => !!id);
  const preview = markets.slice(0, 6).map((m) => m.id);
  return [...new Set([featured?.id ?? '6', ...classLeads, ...preview])];
}

export function LandingPage() {
  const { markets, refreshMarkets } = useStore();
  const [orderbook, setOrderbook] = useState<OrderBook | null>(null);
  const [health, setHealth] = useState({ insuranceFund: 0, restingOrders: 0 });
  const [candlesByMarket, setCandlesByMarket] = useState<Record<string, Candle[]>>({});

  useEffect(() => {
    refreshMarkets();
    const interval = setInterval(refreshMarkets, 5000);
    return () => clearInterval(interval);
  }, [refreshMarkets]);

  useEffect(() => {
    let featuredId = '6';
    const poll = async () => {
      try {
        const m = await api.getMarkets();
        const f = findFeaturedMarket(m);
        if (f) featuredId = f.id;
        api.getOrderBook(featuredId).then(setOrderbook).catch(() => setOrderbook(null));
        api.getHealth().then(setHealth).catch(() => {});
      } catch { /* */ }
    };
    poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (markets.length === 0) return;
    const ids = candleMarketIds(markets);
    fetchCandlesForMarkets(ids).then(setCandlesByMarket);
    const interval = setInterval(() => {
      fetchCandlesForMarkets(ids).then(setCandlesByMarket);
    }, 60000);
    return () => clearInterval(interval);
  }, [markets]);

  const featured = findFeaturedMarket(markets);
  const btcCandles = candlesByMarket[featured?.id ?? ''] ?? [];

  return (
    <div className="overflow-x-hidden">
      <LandingHero markets={markets} orderbook={orderbook} candles={btcCandles} />
      {markets.length > 0 && <LandingTicker markets={markets} />}
      {markets.length > 0 && <LiveStats markets={markets} />}
      {markets.length > 0 && (
        <AssetBento markets={markets} candlesByMarket={candlesByMarket} />
      )}
      <FeatureSections
        market={featured}
        orderbook={orderbook}
        insuranceFund={health.insuranceFund}
        restingOrders={health.restingOrders}
      />
      {markets.length > 0 && (
        <MarketsPreview markets={markets} candlesByMarket={candlesByMarket} />
      )}
      <LandingFaq />
      <CtaBanner />
      <LandingFooter />
    </div>
  );
}
