'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui';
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
import { FeaturesShowcase } from './features-showcase';
import { HowItWorks } from './how-it-works';
import { Skeleton } from '@/components/ui';
import { Reveal } from './reveal';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';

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
          <Skeleton key={i} className="h-24 sm:h-32 rounded-2xl" />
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
      { label: '24h volume', value: vol.text, ready: vol.ready, hint: 'Across all markets' },
      { label: 'Open interest', value: oi.text, ready: oi.ready, hint: 'Notional USD' },
      { label: 'Markets', value: markets.length > 0 ? String(markets.length) : '—', ready: markets.length > 0, hint: 'Listed instruments' },
      { label: 'Highest listed cap', value: maxLeverage > 0 ? `${maxLeverage}x` : '—', ready: maxLeverage > 0, hint: 'Instrument cap; risk tiers apply' },
    ];
  }, [markets]);

  return (
    <section className="landing-section relative border-y border-border/40 overflow-hidden">
      <div className="relative max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
          {stats.map((stat, i) => (
            <Reveal key={stat.label} delay={i * 60} instant={i < 2}>
              <div className="landing-panel landing-panel-interactive landing-stat-card px-4 sm:px-6 py-4 sm:py-6 group/stat">
                <p className="text-nano sm:text-micro uppercase tracking-[0.15em] text-text-dim mb-1.5 sm:mb-2">
                  {stat.label}
                </p>
                <p
                  className={`text-xl sm:text-3xl font-semibold tabular-nums tracking-tight transition-all duration-500 group-hover/stat:scale-[1.02] origin-left ${stat.ready ? 'animate-stat-pop' : 'opacity-40'}`}
                  style={{ animationDelay: `${i * 80}ms` }}
                >
                  {stat.value}
                </p>
                <p className="text-micro text-text-dim mt-1.5 opacity-0 group-hover/stat:opacity-100 md:group-focus-within/stat:opacity-100 transition-opacity duration-300 hidden sm:block">
                  {stat.hint}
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
    <section className="landing-section relative overflow-hidden">
      <div className="absolute inset-0 dot-grid-fine opacity-[0.2]" />
      <div className="absolute inset-0 landing-spotlight opacity-60" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(100%,480px)] h-[240px] bg-brand/[0.06] blur-[80px] rounded-full pointer-events-none" />

      <div className="relative max-w-[1200px] mx-auto px-4 sm:px-6 py-16 sm:py-28 text-center">
        <Reveal instant>
          <p className="landing-section-label mb-4">Perps markets</p>
          <h2 className="text-2xl sm:text-4xl md:text-5xl font-semibold tracking-display mb-4 max-w-2xl mx-auto leading-[1.1]">
            Review markets before you trade
          </h2>
          <p className="text-text-muted text-sm sm:text-lg max-w-md mx-auto mb-8 leading-relaxed">
            Check current prices, funding, and instrument limits in the terminal.
          </p>
          <Button asChild size="lg" className="group btn-primary-shine !px-10 !py-0 min-h-[48px] text-sm sm:text-base hover:scale-[1.02] active:scale-[0.98]">
            <Link href={DEFAULT_TRADE_HREF}>
              Open The Terminal
              <span aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-1">→</span>
            </Link>
          </Button>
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
    <div className="overflow-x-hidden pb-2 md:pb-0 bg-bg">
      <LandingHero markets={markets} orderbook={orderbook} candles={btcCandles} />
      {hasMarkets && <LandingTicker markets={markets} />}
      {hasMarkets && <LiveStats markets={markets} />}
      <FeaturesShowcase />
      <HowItWorks />
      {hasMarkets && (
        <div ref={bentoRef} className="landing-section">
          <AssetBento markets={markets} candlesByMarket={candlesByMarket} />
        </div>
      )}
      {hasMarkets && <MarketsPreview markets={markets} candlesByMarket={candlesByMarket} />}
      <LandingFaq />
      <CtaBanner />
    </div>
  );
}
