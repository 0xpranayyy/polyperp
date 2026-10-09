'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import type { OrderBook, Candle, AssetClass, Market } from '@polyperp/shared';
import { api } from '@/lib/api';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { useIsMobile, usePageVisible } from '@/hooks/use-media-query';
import { LandingHero } from './hero';
import { LandingTicker } from './ticker';
import { AssetClasses } from './asset-classes';
import { FeaturesGrid } from './features-grid';
import { TrustBand } from './trust-band';
import { HowItWorks } from './how-it-works';
import { Skeleton } from '@/components/ui';
import { findFeaturedMarket } from '@/lib/polymarket/adapters';

const LandingFaq = dynamic(
  () => import('./faq').then((m) => ({ default: m.LandingFaq })),
  { loading: () => <SectionSkeleton rows={2} /> },
);

function SectionSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-12 sm:py-20 min-h-[160px]" aria-hidden>
      <div className="space-y-4">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-24 sm:h-32 rounded-[var(--radius-panel)]" />
        ))}
      </div>
    </div>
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

/** The featured market plus the most active market of each other asset class. */
function pickShowcase(markets: ReturnType<typeof useStableMarkets>): Market[] {
  const featured = findFeaturedMarket(markets);
  if (!featured) return [];
  const classes: AssetClass[] = ['crypto', 'equity', 'index', 'commodity'];
  // Front-page showcase prefers recognisable majors over whatever is trending.
  const PREFERRED: Partial<Record<AssetClass, string[]>> = { crypto: ['ETH-USD', 'SOL-USD'] };
  const leads = classes.map((ac) => {
    const pool = markets.filter((m) => m.assetClass === ac && m.id !== featured.id);
    const preferred = PREFERRED[ac]?.map((s) => pool.find((m) => m.symbol === s)).find(Boolean);
    return preferred ?? [...pool].sort((a, b) => b.volume24h - a.volume24h)[0];
  }).filter((m): m is Market => !!m);
  return [featured, ...leads].slice(0, 5);
}

export function LandingPage() {
  const isMobile = useIsMobile();
  const pageVisible = usePageVisible();
  const markets = useStableMarkets();
  const [orderbook, setOrderbook] = useState<OrderBook | null>(null);
  const [candlesByMarket, setCandlesByMarket] = useState<Record<string, Candle[]>>({});
  const [activeId, setActiveId] = useState<string | null>(null);

  // Stable ids so live ticks do not re-trigger fetches (see cf971a6).
  const showcaseKey = useMemo(() => pickShowcase(markets).map((m) => m.id).join(','), [markets]);
  const showcase = useMemo(() => {
    const byId = new Map(markets.map((m) => [m.id, m]));
    return showcaseKey.split(',').map((id) => byId.get(id)).filter((m): m is Market => !!m);
  }, [markets, showcaseKey]);
  const active = showcase.find((m) => m.id === activeId) ?? showcase[0];
  const activeKey = active?.id ?? null;

  // Order book for the market shown in the hero; refreshed slowly, paused when hidden.
  useEffect(() => {
    if (!activeKey || !pageVisible) return;
    let cancelled = false;
    const load = () => {
      api.getOrderBook(activeKey)
        .then((book) => { if (!cancelled) setOrderbook(book); })
        .catch(() => { if (!cancelled) setOrderbook(null); });
    };
    load();
    const interval = setInterval(load, isMobile ? 45_000 : 20_000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [activeKey, pageVisible, isMobile]);

  // Candles for the showcase markets (only the active one on mobile).
  const candleKey = isMobile ? (activeKey ?? '') : showcaseKey;
  useEffect(() => {
    if (!candleKey || !pageVisible) return;
    const ids = candleKey.split(',').filter(Boolean);
    let cancelled = false;
    const load = () => fetchCandlesForMarkets(ids).then((data) => {
      if (!cancelled) setCandlesByMarket((prev) => ({ ...prev, ...data }));
    });
    void load();
    const interval = setInterval(load, isMobile ? 180_000 : 120_000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [candleKey, pageVisible, isMobile]);

  const hasMarkets = markets.length > 0;

  return (
    <div className="overflow-x-hidden pb-2 md:pb-0 bg-bg">
      <LandingHero
        markets={markets}
        showcaseMarkets={showcase}
        active={active}
        onSelect={(m) => setActiveId(m.id)}
        orderbook={orderbook}
        candles={active ? (candlesByMarket[active.id] ?? []) : []}
        compact={isMobile}
      />
      {hasMarkets && <LandingTicker markets={markets} />}
      {hasMarkets && <AssetClasses markets={markets} />}
      <FeaturesGrid />
      <TrustBand />
      <HowItWorks />
      <LandingFaq />
    </div>
  );
}
