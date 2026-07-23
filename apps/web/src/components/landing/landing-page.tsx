'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { OrderBook, Candle, AssetClass } from '@polyperp/shared';
import { api } from '@/lib/api';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { useInView } from '@/hooks/use-in-view';
import { useIsMobile, usePageVisible } from '@/hooks/use-media-query';
import { LandingHero } from './hero';
import { LandingTicker } from './ticker';
import { HowItWorks } from './how-it-works';
import { LandingFooter } from './footer';
import { Reveal } from './reveal';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';

const FeatureSections = dynamic(
  () => import('./feature-sections').then((m) => ({ default: m.FeatureSections })),
  { loading: () => <SectionSkeleton rows={3} /> },
);
const AssetBento = dynamic(
  () => import('./asset-bento').then((m) => ({ default: m.AssetBento })),
  { loading: () => <SectionSkeleton rows={1} tall /> },
);
const MarketsPreview = dynamic(
  () => import('./markets-preview').then((m) => ({ default: m.MarketsPreview })),
  { loading: () => <SectionSkeleton rows={2} tall /> },
);
const LandingFaq = dynamic(
  () => import('./faq').then((m) => ({ default: m.LandingFaq })),
  { loading: () => <SectionSkeleton rows={2} /> },
);

function SectionSkeleton({ rows = 2, tall = false }: { rows?: number; tall?: boolean }) {
  return (
    <div
      className={`max-w-[1400px] mx-auto px-4 sm:px-6 py-12 sm:py-20 ${tall ? 'min-h-[280px]' : 'min-h-[160px]'}`}
      aria-hidden
    >
      <div className="space-y-4">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-24 sm:h-32 rounded-2xl bg-white/[0.03] animate-pulse" />
        ))}
      </div>
    </div>
  );
}

function compactUsd(n: number): { text: string; ready: boolean } {
  if (!Number.isFinite(n) || n <= 0) return { text: '—', ready: false };
  if (n >= 1e9) return { text: `$${(n / 1e9).toFixed(2)}B`, ready: true };
  if (n >= 1e6) return { text: `$${(n / 1e6).toFixed(2)}M`, ready: true };
  if (n >= 1e3) return { text: `$${(n / 1e3).toFixed(1)}K`, ready: true };
  return { text: `$${Math.round(n)}`, ready: true };
}

function LiveStats({ markets }: { markets: ReturnType<typeof useStableMarkets> }) {
  const stats = useMemo(() => {
    const totalVolume = markets.reduce((s, m) => s + (m.volume24h ?? 0), 0);
    const totalOI = markets.reduce((s, m) => s + (m.openInterest ?? 0) * (m.markPrice ?? 0), 0);
    const maxLeverage = markets.length ? Math.max(...markets.map((m) => m.maxLeverage ?? 0)) : 0;
    const vol = compactUsd(totalVolume);
    const oi = compactUsd(totalOI);

    return [
      { label: '24h volume', value: vol.text, ready: vol.ready },
      { label: 'Open interest', value: oi.text, ready: oi.ready },
      { label: 'Markets', value: markets.length > 0 ? String(markets.length) : '—', ready: markets.length > 0 },
      { label: 'Max leverage', value: maxLeverage > 0 ? `${maxLeverage}x` : '—', ready: maxLeverage > 0 },
    ];
  }, [markets]);

  return (
    <section className="landing-section relative border-b border-border/60 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-r from-brand/[0.05] via-transparent to-green/[0.04]" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-10 sm:py-20">
        <p className="landing-section-label text-center mb-6 sm:mb-8">Platform stats</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="glass gradient-border rounded-xl sm:rounded-2xl px-3 sm:px-6 py-4 sm:py-7 h-full relative overflow-hidden"
            >
              <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-brand/30 to-transparent" />
              <p className="text-[9px] sm:text-[10px] uppercase tracking-[0.12em] sm:tracking-[0.15em] text-text-dim mb-1.5 sm:mb-2">
                {stat.label}
              </p>
              <p
                className={`text-xl sm:text-3xl md:text-4xl font-semibold tabular-nums tracking-tight ${
                  stat.ready ? 'opacity-100' : 'opacity-40'
                }`}
              >
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function CtaBanner() {
  return (
    <section className="landing-section relative border-t border-border/60 overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.08] md:opacity-[0.1]" />
      <div className="hidden md:block absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(700px,90vw)] h-[280px] bg-brand/[0.08] blur-[120px] rounded-full" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-14 sm:py-32">
        <Reveal instant>
          <div className="relative mx-auto max-w-3xl rounded-2xl sm:rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.06] to-white/[0.02] px-5 sm:px-12 py-10 sm:py-16 text-center overflow-hidden">
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/50 to-transparent" />
            <h2 className="text-2xl sm:text-4xl md:text-5xl font-semibold tracking-[-0.03em] mb-3 sm:mb-4">
              Ready when you are
            </h2>
            <p className="text-text-muted text-sm sm:text-lg max-w-md mx-auto mb-6 sm:mb-8 leading-relaxed">
              Open the terminal, pick a market, connect only when you trade.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <Link
                href={DEFAULT_TRADE_HREF}
                className="w-full sm:w-auto inline-flex items-center justify-center min-h-[48px] px-8 py-3.5 text-base font-medium rounded-full bg-brand text-black hover:bg-brand/90 transition-colors shadow-[0_0_40px_-8px_rgba(201,255,51,0.5)]"
              >
                Open terminal
              </Link>
              <Link
                href="/markets"
                className="w-full sm:w-auto inline-flex items-center justify-center min-h-[48px] px-8 py-3.5 text-base font-medium rounded-full glass gradient-border hover:bg-white/[0.05] transition-colors"
              >
                All markets
              </Link>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

async function fetchCandlesForMarkets(ids: string[]) {
  const result: Record<string, Candle[]> = {};
  await Promise.all(
    ids.map(async (id) => {
      if (!id) return;
      try {
        result[id] = await api.getCandles(id);
      } catch {
        result[id] = [];
      }
    }),
  );
  return result;
}

function candleMarketIds(markets: ReturnType<typeof useStableMarkets>, mobile: boolean, full: boolean) {
  const featured = findFeaturedMarket(markets);
  const featuredId = featured?.id;
  if (!featuredId) return [];
  if (mobile && !full) return [featuredId];

  const classes: AssetClass[] = ['crypto', 'equity', 'index', 'commodity'];
  const classLeads = classes
    .map((ac) => markets.find((m) => m.assetClass === ac)?.id)
    .filter((id): id is string => !!id);
  return [...new Set([featuredId, ...classLeads])];
}

export function LandingPage() {
  const isMobile = useIsMobile();
  const pageVisible = usePageVisible();
  const markets = useStableMarkets();
  const [bentoRef, bentoInView] = useInView('200px');
  const [orderbook, setOrderbook] = useState<OrderBook | null>(null);
  const [health, setHealth] = useState({ insuranceFund: 0, restingOrders: 0 });
  const [candlesByMarket, setCandlesByMarket] = useState<Record<string, Candle[]>>({});

  const featured = useMemo(() => findFeaturedMarket(markets), [markets]);
  const featuredId = featured?.id ?? null;

  const candleIdsKey = useMemo(() => {
    if (markets.length === 0 || !featuredId) return '';
    const ids = candleMarketIds(markets, isMobile, bentoInView);
    return ids.sort().join(',');
  }, [markets, isMobile, bentoInView, featuredId]);

  useEffect(() => {
    if (!featuredId || !pageVisible) return;

    let cancelled = false;
    const loadAux = () => {
      api.getOrderBook(featuredId)
        .then((book) => { if (!cancelled) setOrderbook(book); })
        .catch(() => { if (!cancelled) setOrderbook(null); });
      api.getHealth()
        .then((h) => { if (!cancelled) setHealth(h); })
        .catch(() => {});
    };

    loadAux();
    const interval = setInterval(loadAux, isMobile ? 45_000 : 30_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [featuredId, pageVisible, isMobile]);

  useEffect(() => {
    if (!candleIdsKey || !pageVisible) return;
    const ids = candleIdsKey.split(',').filter(Boolean);
    let cancelled = false;

    fetchCandlesForMarkets(ids).then((data) => {
      if (!cancelled) setCandlesByMarket((prev) => ({ ...prev, ...data }));
    });

    const interval = setInterval(() => {
      fetchCandlesForMarkets(ids).then((data) => {
        if (!cancelled) setCandlesByMarket((prev) => ({ ...prev, ...data }));
      });
    }, isMobile ? 180_000 : 120_000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [candleIdsKey, pageVisible, isMobile]);

  const btcCandles = featuredId ? (candlesByMarket[featuredId] ?? []) : [];
  const hasMarkets = markets.length > 0;

  return (
    <div className="overflow-x-hidden pb-2 md:pb-0">
      <LandingHero markets={markets} orderbook={orderbook} candles={btcCandles} />
      {hasMarkets && <LandingTicker markets={markets} />}
      {hasMarkets && <LiveStats markets={markets} />}
      <HowItWorks />
      {hasMarkets && (
        <div ref={bentoRef} className="landing-section">
          <AssetBento markets={markets} candlesByMarket={candlesByMarket} />
        </div>
      )}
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
