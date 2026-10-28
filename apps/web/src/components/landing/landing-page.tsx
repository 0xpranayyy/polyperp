'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import type { OrderBook, Candle, AssetClass, Market } from '@polyperp/shared';
import { api } from '@/lib/api';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { useIsMobile, usePageVisible } from '@/hooks/use-media-query';
import { LandingHero } from './hero';
import { AssetClasses } from './asset-classes';
import { ProductDetails } from './product-details';
import { HowItFits } from './how-it-fits';
import { ClosingCta } from './closing-cta';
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
    <div className="px-landing-page overflow-x-hidden pb-2 md:pb-0">
      <div className="px-landing-page__backdrop" aria-hidden="true">
        <svg viewBox="0 0 1440 3600" preserveAspectRatio="none" focusable="false">
          <defs>
            <linearGradient id="px-page-contour" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#c9ff33" stopOpacity=".04" />
              <stop offset="48%" stopColor="#00e676" stopOpacity=".36" />
              <stop offset="100%" stopColor="#c9ff33" stopOpacity=".06" />
            </linearGradient>
            <linearGradient id="px-page-contour-alt" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#00e676" stopOpacity=".03" />
              <stop offset="56%" stopColor="#c9ff33" stopOpacity=".23" />
              <stop offset="100%" stopColor="#00e676" stopOpacity=".04" />
            </linearGradient>
          </defs>
          <g fill="none" strokeWidth="1">
            <g stroke="url(#px-page-contour)">
              <path d="M-80 360 C150 170 280 510 500 335 S850 160 1030 360 1280 515 1520 275" />
              <path d="M-80 384 C150 194 280 534 500 359 S850 184 1030 384 1280 539 1520 299" />
              <path d="M-80 408 C150 218 280 558 500 383 S850 208 1030 408 1280 563 1520 323" />
              <path d="M-80 432 C150 242 280 582 500 407 S850 232 1030 432 1280 587 1520 347" />
              <path d="M-80 1380 C170 1190 300 1515 540 1360 S860 1190 1080 1390 1300 1515 1520 1300" />
              <path d="M-80 1404 C170 1214 300 1539 540 1384 S860 1214 1080 1414 1300 1539 1520 1324" />
              <path d="M-80 1428 C170 1238 300 1563 540 1408 S860 1238 1080 1438 1300 1563 1520 1348" />
              <path d="M-80 1452 C170 1262 300 1587 540 1432 S860 1262 1080 1462 1300 1587 1520 1372" />
            </g>
            <g stroke="url(#px-page-contour-alt)">
              <path d="M-80 2370 C160 2180 330 2530 560 2355 S870 2185 1060 2390 1300 2515 1520 2290" />
              <path d="M-80 2394 C160 2204 330 2554 560 2379 S870 2209 1060 2414 1300 2539 1520 2314" />
              <path d="M-80 2418 C160 2228 330 2578 560 2403 S870 2233 1060 2438 1300 2563 1520 2338" />
              <path d="M-80 2442 C160 2252 330 2602 560 2427 S870 2257 1060 2462 1300 2587 1520 2362" />
              <path d="M-80 3160 C180 2980 320 3300 560 3135 S870 2970 1080 3180 1300 3290 1520 3080" />
              <path d="M-80 3184 C180 3004 320 3324 560 3159 S870 2994 1080 3204 1300 3314 1520 3104" />
              <path d="M-80 3208 C180 3028 320 3348 560 3183 S870 3018 1080 3228 1300 3338 1520 3128" />
            </g>
          </g>
          <g fill="#c9ff33" opacity=".35">
            <circle cx="330" cy="302" r="2" />
            <circle cx="1032" cy="383" r="2" />
            <circle cx="540" cy="1406" r="2" />
            <circle cx="1062" cy="2437" r="2" />
            <circle cx="560" cy="3182" r="2" />
          </g>
        </svg>
      </div>
      <div className="relative z-[1]">
        <LandingHero
          markets={markets}
          showcaseMarkets={showcase}
          active={active}
          onSelect={(m) => setActiveId(m.id)}
          orderbook={orderbook}
          candles={active ? (candlesByMarket[active.id] ?? []) : []}
          compact={isMobile}
        />
        {hasMarkets && <AssetClasses markets={markets} />}
        <ProductDetails market={active} />
        <HowItFits />
        <LandingFaq />
        <ClosingCta marketCount={markets.length} />
      </div>
    </div>
  );
}
