'use client';

import { Spinner } from '@/components/ui';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { resolveMarketFromRoute } from '@/lib/polymarket/adapters';
import { PriceChart, type ChartInterval } from '@/components/price-chart';
import { OrderBookPanel, TradesPanel } from '@/components/orderbook';
import { isRateLimited, isRateLimitError, noteRateLimited, retryAfterSeconds } from '@/lib/rate-limit';
import { MarketOverviewPanel } from '@/components/market-overview-panel';
import { MarketHeader } from '@/components/market-header';
import { TradePanel } from '@/components/trade-panel';
import { AdvancedOrders } from '@/components/advanced-orders';
import { OpenOrdersPanel } from '@/components/open-orders';
import { FillsPanel } from '@/components/fills-panel';
import { OrderHistoryPanel } from '@/components/order-history-panel';
import { MobileTradeBar } from '@/components/mobile-trade-bar';
import { PositionsTable } from '@/components/positions-table';
import { Card, PanelTabs } from '@/components/ui';
import { useDisplaySettings } from '@/hooks/use-display-settings';
import { saveSettings, loadSettings } from '@/lib/settings-store';
import { useTradeHotkeys } from '@/hooks/use-trade-hotkeys';
import { EMPTY_OPEN_ORDERS, refreshOpenOrders, useOpenOrdersStore } from '@/lib/open-orders';
import { chartLines } from '@/lib/trading-tools';
import { fmtPrice } from '@/lib/format-market';

import type { Candle } from '@polyperp/shared';

const DEPTH_POLL_MS = 30_000;
const ACCOUNT_POLL_MS = 45_000;
const CANDLE_POLL_MS = 60_000;
/** 1m and 5m candles move too fast for a one-minute refresh. Still one request per poll. */
const FAST_CANDLE_POLL_MS = 15_000;

export default function TradePage() {
  const params = useParams();
  const router = useRouter();
  const marketId = params.id as string;
  const {
    markets,
    selectedMarket,
    orderBook,
    bookUpdatedAt,
    recentTrades,
    positions,
    depthFeedLive,
    selectMarket,
    refreshMarketDepth,
    refreshPositions,
    refreshFills,
    token,
    setOrderPrefill,
  } = useStore();
  const openOrders = useOpenOrdersStore((s) => s.accountKey === (token?.toLowerCase() ?? null) ? s.orders : EMPTY_OPEN_ORDERS);

  // One poll for open orders, shared by the chart lines and the Orders panel.
  useEffect(() => {
    if (!token) return;
    void refreshOpenOrders(token, true);
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshOpenOrders(token);
    }, 20_000);
    const onOrders = () => { void refreshOpenOrders(token, true); };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refreshOpenOrders(token, true);
    };
    window.addEventListener('perpsx:orders', onOrders);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(t);
      window.removeEventListener('perpsx:orders', onOrders);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [token]);
  const { compact, chartInterval: savedInterval } = useDisplaySettings();
  const [candles, setCandles] = useState<Candle[]>([]);
  const [chartInterval, setChartInterval] = useState<ChartInterval>(savedInterval);
  const [bottomPanel, setBottomPanel] = useState<'positions' | 'orders' | 'history' | 'fills'>('positions');
  const [sidePanel, setSidePanel] = useState<'overview' | 'book' | 'flow'>('book');

  const marketsLoaded = markets.length > 0;
  const market = selectedMarket ?? resolveMarketFromRoute(markets, marketId);

  useTradeHotkeys(!!market);
  const marketPositions = positions.filter((p) => p.marketId === (market?.id ?? marketId));

  useEffect(() => {
    setChartInterval(savedInterval);
  }, [savedInterval]);

  // Resolve the route to a market id only. Depending on `markets` here was the
  // cause of a request storm: every WebSocket price tick replaces that array,
  // so the effect re-ran several times a second, and each run called
  // selectMarket -> refreshMarketDepth -> order book + trades. That hammered
  // the API into sustained 429s, which in turn made order placement fail with
  // a reply the SDK could not parse.
  const resolvedMarketId = resolveMarketFromRoute(markets, marketId)?.id;

  useEffect(() => {
    if (!resolvedMarketId) return;
    if (resolvedMarketId !== marketId) {
      router.replace(`/trade/${resolvedMarketId}`);
      return;
    }
    // Read the market imperatively so price updates do not re-trigger this.
    const current = useStore.getState().markets.find((m) => m.id === resolvedMarketId);
    if (current) void selectMarket(current);
  }, [resolvedMarketId, marketId, selectMarket, router]);

  // Same hazard as the effect above: depending on `markets` made this callback
  // a new function on every price tick, which re-ran the effect below, refetched
  // candles immediately and restarted its interval — roughly two requests a
  // second instead of one a minute. It only needs the resolved id.
  const loadCandles = useCallback(async () => {
    if (!resolvedMarketId || isRateLimited()) return;
    try {
      const next = await api.getCandles(resolvedMarketId, chartInterval);
      setCandles(next);
    } catch (err) {
      if (isRateLimitError(err)) noteRateLimited(retryAfterSeconds(err));
      /* keep last snapshot */
    }
  }, [resolvedMarketId, chartInterval]);

  useEffect(() => {
    void loadCandles();
    const fast = chartInterval === '1m' || chartInterval === '5m';
    const interval = setInterval(() => void loadCandles(), fast ? FAST_CANDLE_POLL_MS : CANDLE_POLL_MS);
    return () => clearInterval(interval);
  }, [loadCandles, chartInterval]);

  useEffect(() => {
    if (!marketId || depthFeedLive) return;
    const tick = () => { void refreshMarketDepth(marketId); };
    tick();
    const interval = setInterval(tick, DEPTH_POLL_MS);
    return () => clearInterval(interval);
  }, [marketId, refreshMarketDepth, depthFeedLive]);

  useEffect(() => {
    if (!token) return;
    // Positions and fills also arrive over the session WebSocket, so this poll
    // is a safety net rather than the primary feed. At 15s, alongside the other
    // pollers on this page, it was a steady contributor to 429s.
    const tick = () => {
      if (isRateLimited()) return;
      refreshPositions();
      refreshFills();
    };
    tick();
    const interval = setInterval(tick, ACCOUNT_POLL_MS);
    return () => clearInterval(interval);
  }, [token, refreshPositions, refreshFills]);

  const handleIntervalChange = (interval: ChartInterval) => {
    setChartInterval(interval);
    const s = loadSettings(token);
    saveSettings({ ...s, trading: { ...s.trading, chartInterval: interval } }, token);
  };

  const handleBookPrice = (price: number, side: 'buy' | 'sell') => {
    setOrderPrefill({ price, side });
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  if (!market && marketsLoaded) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 px-4 text-center">
        <p className="text-lg font-medium">Market not found</p>
        <p className="text-sm text-text-muted max-w-sm">Unknown market &quot;{marketId}&quot;</p>
        <Link href="/markets" className="inline-flex items-center justify-center px-6 py-3 text-base font-medium rounded-full bg-surface-2 text-white border border-border hover:border-border-hover transition-all">
          Markets
        </Link>
      </div>
    );
  }

  if (!market) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <Spinner size="lg" />
      </div>
    );
  }

  const gap = compact ? 'gap-2' : 'gap-3';
  const chartLineSet = chartLines(market.id, positions, openOrders, (n) => fmtPrice(n, market.priceDecimals ?? 2));

  return (
    <div className={clsx('max-w-[1600px] mx-auto px-3 sm:px-4 py-3 sm:py-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:pb-20 xl:pb-6', compact && 'text-data')}>
      {/*
        The visible title is MarketSwitcher, a dropdown button, so the primary
        screen in the app had no h1 at all. Screen-reader users landed on an
        untitled page. Visually hidden because the market name is already
        rendered in the switcher.
      */}
      <h1 className="sr-only">{market.symbol} perpetual futures — The Terminal</h1>

      <MarketHeader market={market} />

      {/*
        Mobile: scroll stack (Chart → Trade → Book), with a pinned Long / Short
        bar that jumps to the ticket. No hide/show tabs (prevents chart blink).
        Desktop: 12-col grid with sticky trade panel.
      */}
      <div className={clsx('grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(330px,380px)] mt-3 min-w-0', gap)}>
        {/* At desktop sizes the chart and book form one workspace. */}
        <div className="contents xl:col-start-1 xl:row-start-1 xl:grid xl:min-w-0 xl:grid-cols-[minmax(0,2fr)_minmax(250px,0.9fr)] xl:content-start xl:gap-3">
          <Card
            className="order-1 overflow-hidden terminal-panel !rounded-[var(--radius-panel)] h-[300px] sm:h-[340px] xl:h-[min(44vh,440px)] min-h-[300px] shrink-0 xl:order-none"
            padding={false}
          >
            <PriceChart
              candles={candles}
              symbol={market.symbol}
              interval={chartInterval}
              onIntervalChange={handleIntervalChange}
              lines={chartLineSet}
            />
          </Card>

          <Card
            className="order-3 flex min-w-0 flex-col terminal-panel !rounded-[var(--radius-panel)] h-[300px] sm:h-[360px] xl:h-[min(44vh,440px)] min-h-0 shrink-0 xl:order-none"
            padding={false}
          >
            <PanelTabs
              fill
              tabs={[
                { id: 'overview', label: 'Overview' },
                { id: 'book', label: 'Book' },
                { id: 'flow', label: 'Flow' },
              ]}
              active={sidePanel}
              onChange={(id) => setSidePanel(id as typeof sidePanel)}
            />
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {sidePanel === 'overview' && <MarketOverviewPanel market={market} candles={candles} />}
              {sidePanel === 'book' && <OrderBookPanel book={orderBook} onPriceClick={handleBookPrice} updatedAt={bookUpdatedAt} live={depthFeedLive} priceDecimals={market.priceDecimals} quantityDecimals={market.quantityDecimals} tickSize={market.tickSize} />}
              {sidePanel === 'flow' && <TradesPanel trades={recentTrades} markPrice={market.markPrice} priceDecimals={market.priceDecimals} quantityDecimals={market.quantityDecimals} />}
            </div>
          </Card>

          <Card className={clsx('order-4 min-w-0 overflow-hidden terminal-panel !rounded-[var(--radius-panel)] xl:order-none xl:col-span-2', compact && 'text-xs')} padding={false}>
            <PanelTabs
              fill
              tabs={[
                { id: 'positions', label: `Positions (${marketPositions.length})` },
                { id: 'orders', label: 'Open Orders' },
                { id: 'history', label: 'Order History' },
                { id: 'fills', label: 'Trade History' },
              ]}
              active={bottomPanel}
              onChange={(id) => setBottomPanel(id as typeof bottomPanel)}
            />
            <div className="max-h-[300px] min-h-[150px] min-w-0 overflow-auto xl:max-h-[min(34vh,300px)]">
              {bottomPanel === 'positions' && <PositionsTable positions={marketPositions} embedded />}
              {bottomPanel === 'orders' && <OpenOrdersPanel marketId={marketId} />}
              {bottomPanel === 'history' && <OrderHistoryPanel key={marketId} marketId={marketId} />}
              {bottomPanel === 'fills' && <FillsPanel key={marketId} marketId={marketId} priceDecimals={market.priceDecimals} />}
            </div>
          </Card>

        </div>

        {/* Trade — follows the chart on mobile; occupies a dedicated right
            column on desktop and never determines the activity panel position. */}
        <div id="order-ticket" className="order-2 xl:col-start-2 xl:row-start-1 xl:sticky xl:top-4 xl:self-start scroll-mt-20 min-w-0">
          <TradePanel market={market} compact={compact} onSwitchBottomPanel={setBottomPanel} />
          <div className="mt-3"><AdvancedOrders market={market} /></div>
        </div>

      </div>

      <MobileTradeBar ticketId="order-ticket" />
    </div>
  );
}
