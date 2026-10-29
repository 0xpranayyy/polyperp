'use client';

import { Spinner } from '@/components/ui';
import { useEffect, useState, useCallback, useRef } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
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
import { useWatchlist } from '@/lib/watchlist';
import { MarketIcon } from '@/components/market-icon';
import { Star } from 'lucide-react';
import { normalizeChartCandles, type ChartDataSnapshot } from '@/lib/chart-data';
import { filterByMarket } from '@/lib/market-scope';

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
  const [candleSnapshot, setCandleSnapshot] = useState<ChartDataSnapshot | null>(null);
  const [candleRetry, setCandleRetry] = useState(0);
  const [chartInterval, setChartInterval] = useState<ChartInterval>(savedInterval);
  const [bottomPanel, setBottomPanel] = useState<'positions' | 'orders' | 'history' | 'fills'>('positions');
  const [accountMarketScope, setAccountMarketScope] = useState<'all' | 'current'>('all');
  const [sidePanel, setSidePanel] = useState<'overview' | 'book' | 'flow'>('book');
  const [workspaceHeight, setWorkspaceHeight] = useState(560);
  const chartWorkspaceRef = useRef<HTMLDivElement>(null);
  const [chartFullscreen, setChartFullscreen] = useState(false);
  const watchlist = useWatchlist((s) => s.ids);
  const watchlistHydrated = useWatchlist((s) => s.hydrated);
  const hydrateWatchlist = useWatchlist((s) => s.hydrate);
  const toggleWatchlist = useWatchlist((s) => s.toggle);

  useEffect(() => { hydrateWatchlist(); }, [hydrateWatchlist]);
  useEffect(() => {
    const updateDefaultHeight = () => {
      setWorkspaceHeight(Math.min(840, Math.max(480, Math.round(window.innerHeight * 0.76))));
    };
    updateDefaultHeight();
    window.addEventListener('resize', updateDefaultHeight);
    return () => window.removeEventListener('resize', updateDefaultHeight);
  }, []);
  useEffect(() => {
    const syncFullscreen = () => setChartFullscreen(document.fullscreenElement === chartWorkspaceRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const toggleChartFullscreen = useCallback(() => {
    const workspace = chartWorkspaceRef.current;
    if (!workspace) return;
    if (document.fullscreenElement === workspace) {
      void document.exitFullscreen();
    } else {
      void workspace.requestFullscreen().catch(() => { /* Fullscreen can be blocked by browser policy. */ });
    }
  }, []);

  const resizeWorkspace = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = workspaceHeight;
    const move = (moveEvent: PointerEvent) => {
      setWorkspaceHeight(Math.min(840, Math.max(400, startHeight + moveEvent.clientY - startY)));
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop, { once: true });
    window.addEventListener('pointercancel', stop, { once: true });
  }, [workspaceHeight]);

  const marketsLoaded = markets.length > 0;
  const resolvedMarketId = resolveMarketFromRoute(markets, marketId)?.id;
  const market = selectedMarket ?? resolveMarketFromRoute(markets, marketId);

  useTradeHotkeys(!!market);
  const scopedMarketId = accountMarketScope === 'current' ? (resolvedMarketId ?? market?.id ?? marketId) : undefined;
  const visiblePositions = filterByMarket(positions, scopedMarketId);

  useEffect(() => {
    setChartInterval(savedInterval);
  }, [savedInterval]);

  // Resolve the route to a market id only. Depending on `markets` here was the
  // cause of a request storm: every WebSocket price tick replaces that array,
  // so the effect re-ran several times a second, and each run called
  // selectMarket -> refreshMarketDepth -> order book + trades. That hammered
  // the API into sustained 429s, which in turn made order placement fail with
  // a reply the SDK could not parse.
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

  const chartDataKey = `${resolvedMarketId ?? marketId}:${chartInterval}`;
  useEffect(() => {
    if (!resolvedMarketId) return;
    let active = true;
    let inFlight = false;
    setCandleSnapshot({ key: chartDataKey, candles: [], status: 'loading' });

    const loadCandles = async () => {
      if (!active || inFlight) return;
      if (isRateLimited()) {
        setCandleSnapshot((current) => ({
          key: chartDataKey,
          candles: current?.key === chartDataKey ? current.candles : [],
          status: 'error',
          error: 'rate-limited',
        }));
        return;
      }
      inFlight = true;
      try {
        const next = normalizeChartCandles(await api.getCandles(resolvedMarketId, chartInterval));
        if (!active) return;
        setCandleSnapshot({
          key: chartDataKey,
          candles: next,
          status: next.length > 0 ? 'ready' : 'empty',
        });
      } catch (err) {
        if (!active) return;
        const rateLimited = isRateLimitError(err);
        if (rateLimited) noteRateLimited(retryAfterSeconds(err));
        setCandleSnapshot((current) => ({
          key: chartDataKey,
          candles: current?.key === chartDataKey ? current.candles : [],
          status: 'error',
          error: rateLimited ? 'rate-limited' : 'unavailable',
        }));
      } finally {
        inFlight = false;
      }
    };

    void loadCandles();
    const fast = chartInterval === '1m' || chartInterval === '5m';
    const interval = setInterval(() => void loadCandles(), fast ? FAST_CANDLE_POLL_MS : CANDLE_POLL_MS);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [resolvedMarketId, marketId, chartInterval, chartDataKey, candleRetry]);

  const activeCandleSnapshot = candleSnapshot?.key === chartDataKey ? candleSnapshot : null;
  const candles = activeCandleSnapshot?.candles ?? [];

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
    <div className={clsx('max-w-[1920px] mx-auto px-3 sm:px-4 py-3 sm:py-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:pb-20 xl:pb-6', compact && 'text-data')}>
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
      <div style={{ '--terminal-workspace-height': `${workspaceHeight}px` } as CSSProperties} className={clsx('grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(330px,380px)] mt-3 min-w-0', gap)}>
        {/* At desktop sizes the chart and book form one workspace. */}
        <div className="contents xl:col-start-1 xl:row-start-1 xl:grid xl:min-w-0 xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,0.9fr)] xl:content-start xl:gap-3">
          <div
            ref={chartWorkspaceRef}
            className={clsx(
              'order-1 min-w-0 overflow-hidden xl:order-none',
              chartFullscreen
                ? 'fixed inset-0 z-[100] grid grid-rows-1 bg-[#08090b] p-2 sm:p-3'
                : 'h-[300px] min-h-[300px] shrink-0 sm:h-[340px] xl:h-[var(--terminal-workspace-height)]',
            )}
          >
            <div className="flex h-full min-h-0 min-w-0 gap-2">
              <aside aria-label="Favorite markets" className={clsx(
                'flex min-w-0 shrink-0 gap-1.5 overflow-auto scrollbar-none',
                chartFullscreen
                  ? 'absolute left-2 right-2 top-2 z-10 h-12 flex-row rounded-xl border border-white/[0.08] bg-black/70 p-1.5 backdrop-blur sm:bottom-3 sm:left-3 sm:right-auto sm:top-3 sm:h-auto sm:w-[168px] sm:flex-col sm:rounded-2xl'
                  : 'h-12 flex-row rounded-xl border border-white/[0.08] bg-surface p-1.5 xl:h-full xl:w-[168px] xl:flex-col xl:overflow-y-auto xl:overflow-x-hidden',
                chartFullscreen && 'sm:static sm:mb-0 sm:mt-0',
              )}>
                <div className="hidden w-full items-center justify-between px-2 pb-1 pt-0.5 xl:flex">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-dim">Watchlist</span>
                  <Star aria-hidden="true" size={12} className="text-text-dim" />
                </div>
                <div className="flex shrink-0 items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.035] p-1.5 xl:w-full xl:justify-between xl:p-2">
                  <div className="flex min-w-0 items-center gap-2 xl:flex-1">
                    <MarketIcon market={market} className="h-7 w-7 shrink-0 rounded-md" />
                    <span className="text-[11px] font-semibold xl:hidden">{market.symbol}</span>
                    <div className="hidden min-w-0 xl:block">
                      <p className="truncate text-[11px] font-semibold text-white">{market.symbol}</p>
                      <p className="font-data text-[10px] tabular-nums text-text-dim">${fmtPrice(market.markPrice, market.priceDecimals ?? 2)}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleWatchlist(market.id)}
                    aria-pressed={watchlist.includes(market.id)}
                    aria-label={watchlist.includes(market.id) ? `Remove ${market.symbol} from favorites` : `Add ${market.symbol} to favorites`}
                    title={watchlist.includes(market.id) ? 'Remove from favorites' : 'Add to favorites'}
                    className={clsx('flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors focus-ring', watchlist.includes(market.id) ? 'text-amber-300' : 'text-text-dim hover:text-white')}
                  >
                    <Star aria-hidden="true" size={13} fill={watchlist.includes(market.id) ? 'currentColor' : 'none'} />
                  </button>
                  <span className="sr-only">{market.symbol} selected</span>
                </div>
                {watchlistHydrated && watchlist.filter((id) => id !== market.id).map((id) => {
                  const favorite = markets.find((item) => item.id === id);
                  if (!favorite) return null;
                  return (
                    <div key={favorite.id} className="group flex h-9 shrink-0 items-center rounded-lg border border-transparent transition-colors hover:border-white/[0.08] hover:bg-white/[0.06] xl:h-auto xl:min-h-[54px] xl:w-full">
                      <Link
                        href={`/trade/${favorite.id}`}
                        aria-label={`Switch to ${favorite.symbol}`}
                        title={`${favorite.symbol} · ${favorite.name}`}
                        className="flex min-w-0 flex-1 items-center gap-2 px-1.5 text-xs font-semibold text-text-muted hover:text-white focus-ring xl:px-2"
                      >
                        <MarketIcon market={favorite} className="h-7 w-7 shrink-0 rounded-md" />
                        <div className="hidden min-w-0 flex-1 xl:block">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[11px] font-semibold">{favorite.symbol}</span>
                            <span className={clsx('font-data text-[10px] tabular-nums', favorite.change24h >= 0 ? 'text-green' : 'text-red')}>
                              {favorite.change24h >= 0 ? '+' : ''}{favorite.change24h.toFixed(1)}%
                            </span>
                          </div>
                          <p className="mt-0.5 truncate font-data text-[10px] tabular-nums text-text-dim">${fmtPrice(favorite.markPrice, favorite.priceDecimals ?? 2)}</p>
                        </div>
                        <span className="xl:hidden">{favorite.symbol}</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => toggleWatchlist(favorite.id)}
                        aria-label={`Remove ${favorite.symbol} from favorites`}
                        title="Remove from favorites"
                        className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-amber-300/75 opacity-100 transition-colors hover:text-amber-200 focus-ring xl:opacity-0 xl:group-hover:opacity-100 xl:group-focus-within:opacity-100"
                      >
                        <Star aria-hidden="true" size={12} fill="currentColor" />
                      </button>
                    </div>
                  );
                })}
                {watchlistHydrated && watchlist.filter((id) => id !== market.id).length === 0 && (
                  <span className="flex items-center px-2 text-[11px] text-text-dim whitespace-nowrap xl:hidden">Star tickers to pin them here</span>
                )}
              </aside>
              <Card
                className={clsx(
                  'min-h-0 min-w-0 flex-1 overflow-hidden terminal-panel !rounded-[var(--radius-panel)]',
                  chartFullscreen ? 'pt-12 sm:pt-0 sm:pl-[176px]' : 'h-full',
                )}
                padding={false}
              >
                <PriceChart
                  candles={candles}
                  symbol={market.symbol}
                  interval={chartInterval}
                  onIntervalChange={handleIntervalChange}
                  dataStatus={activeCandleSnapshot?.status ?? 'loading'}
                  dataError={activeCandleSnapshot?.error ?? null}
                  onRetry={() => setCandleRetry((retry) => retry + 1)}
                  onToggleFullscreen={toggleChartFullscreen}
                  isFullscreen={chartFullscreen}
                  lines={chartLineSet}
                />
              </Card>
            </div>
          </div>

          <Card
            className="order-3 flex min-w-0 flex-col terminal-panel !rounded-[var(--radius-panel)] h-[300px] sm:h-[360px] xl:h-[var(--terminal-workspace-height)] min-h-0 shrink-0 xl:order-none"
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

          <div
            role="separator"
            aria-label="Resize chart and market panels"
            aria-orientation="horizontal"
            aria-valuemin={400}
            aria-valuemax={840}
            aria-valuenow={Math.round(workspaceHeight)}
            tabIndex={0}
            onPointerDown={resizeWorkspace}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp') setWorkspaceHeight((height) => Math.min(840, height + 24));
              if (event.key === 'ArrowDown') setWorkspaceHeight((height) => Math.max(400, height - 24));
            }}
            className="order-4 hidden h-3 touch-none cursor-row-resize items-center justify-center xl:col-span-2 xl:flex xl:order-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            title="Drag to resize the chart and market panels"
          >
            <span className="flex h-1 w-12 items-center justify-center rounded-full bg-white/[0.12] transition-all hover:w-16 hover:bg-brand/60" />
          </div>

          <Card className={clsx('order-5 min-w-0 overflow-hidden terminal-panel !rounded-[var(--radius-panel)] xl:order-none xl:col-span-2', compact && 'text-xs')} padding={false}>
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
              <span className="text-[11px] text-text-dim">Account activity</span>
              <div role="group" aria-label="Activity market filter" className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 p-0.5">
                {(['all', 'current'] as const).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    aria-pressed={accountMarketScope === scope}
                    onClick={() => setAccountMarketScope(scope)}
                    className={clsx('rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors focus-ring', accountMarketScope === scope ? 'bg-white/[0.1] text-white' : 'text-text-muted hover:text-white')}
                  >
                    {scope === 'all' ? 'All markets' : 'Current market'}
                  </button>
                ))}
              </div>
            </div>
            <PanelTabs
              fill
              tabs={[
                { id: 'positions', label: `Positions (${visiblePositions.length})` },
                { id: 'orders', label: 'Open Orders' },
                { id: 'history', label: 'Order History' },
                { id: 'fills', label: 'Trade History' },
              ]}
              active={bottomPanel}
              onChange={(id) => setBottomPanel(id as typeof bottomPanel)}
            />
            <div className="min-h-[220px] max-h-[min(52vh,420px)] min-w-0 overflow-auto xl:max-h-[min(44vh,480px)]">
              {bottomPanel === 'positions' && <PositionsTable positions={visiblePositions} embedded />}
              {bottomPanel === 'orders' && <OpenOrdersPanel marketId={scopedMarketId} />}
              {bottomPanel === 'history' && <OrderHistoryPanel key={scopedMarketId ?? 'all-markets'} marketId={scopedMarketId} />}
              {bottomPanel === 'fills' && <FillsPanel key={scopedMarketId ?? 'all-markets'} marketId={scopedMarketId} priceDecimals={market.priceDecimals} />}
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
