'use client';

import { Spinner } from '@/components/ui';
import { useEffect, useState, useCallback, useRef } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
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
import { MobileTerminal } from '@/components/mobile/mobile-terminal';
import { useDisplaySettings } from '@/hooks/use-display-settings';
import { useIsMobile } from '@/hooks/use-media-query';
import { saveSettings, loadSettings } from '@/lib/settings-store';
import { useTradeHotkeys } from '@/hooks/use-trade-hotkeys';
import { EMPTY_OPEN_ORDERS, refreshOpenOrders, useOpenOrdersStore } from '@/lib/open-orders';
import { chartLines } from '@/lib/trading-tools';
import { fmtPrice } from '@/lib/format-market';
import styles from './trade-terminal.module.css';
import { useWatchlist } from '@/lib/watchlist';
import { MarketIcon } from '@/components/market-icon';
import { GripVertical, Star } from 'lucide-react';
import { normalizeChartCandles, type ChartDataSnapshot } from '@/lib/chart-data';
import { filterByMarket } from '@/lib/market-scope';
import { DEFAULT_TERMINAL_LAYOUT, REORDERABLE_TERMINAL_PANELS, fitTerminalWidths, hasSavedTerminalLayout, loadTerminalLayout, moveTerminalPanel, saveTerminalLayout, type TerminalPanel } from '@/lib/terminal-layout';
import type { Market } from '@polyperp/shared';

const DEPTH_POLL_MS = 30_000;
const ACCOUNT_POLL_MS = 45_000;
const CANDLE_POLL_MS = 60_000;
/** 1m and 5m candles move too fast for a one-minute refresh. Still one request per poll. */
const FAST_CANDLE_POLL_MS = 15_000;

function PanelDragHandle({
  panel,
  disabled,
  onStart,
  onKeyDown,
}: {
  panel: TerminalPanel;
  disabled: boolean;
  onStart: (panel: TerminalPanel, event: ReactDragEvent<HTMLElement>) => void;
  onKeyDown: (panel: TerminalPanel, delta: -1 | 1, event: ReactKeyboardEvent<HTMLElement>) => void;
}) {
  const label = panel === 'activity' ? 'Account activity' : panel === 'market' ? 'Market data' : panel === 'ticket' ? 'Order ticket' : panel === 'chart' ? 'Chart' : 'Watchlist';
  return (
    <button
      type="button"
      draggable={!disabled}
      aria-label={`Rearrange ${label}. Drag to move, or use left and right arrow keys.`}
      title={`Drag to rearrange ${label}`}
      onDragStart={(event) => onStart(panel, event)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') onKeyDown(panel, -1, event);
        if (event.key === 'ArrowRight') onKeyDown(panel, 1, event);
      }}
      className="flex h-6 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-text-dim transition-colors hover:bg-white/[0.08] hover:text-white active:cursor-grabbing focus-ring disabled:hidden xl:flex"
      disabled={disabled}
    >
      <GripVertical aria-hidden="true" size={14} />
    </button>
  );
}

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
  // Phones get their own arrangement of the terminal (components/mobile).
  // Decided in JS rather than CSS so only one order ticket is ever mounted:
  // two would register competing trade actions and duplicate the account polls.
  const isMobile = useIsMobile();
  const { compact, chartInterval: savedInterval } = useDisplaySettings();
  const [candleSnapshot, setCandleSnapshot] = useState<ChartDataSnapshot | null>(null);
  const [candleRetry, setCandleRetry] = useState(0);
  const [chartInterval, setChartInterval] = useState<ChartInterval>(savedInterval);
  const [bottomPanel, setBottomPanel] = useState<'positions' | 'orders' | 'history' | 'fills'>('positions');
  const [accountMarketScope, setAccountMarketScope] = useState<'all' | 'current'>('all');
  const [sidePanel, setSidePanel] = useState<'overview' | 'book' | 'flow'>('book');
  const [orderEntryMode, setOrderEntryMode] = useState<'standard' | 'advanced'>('standard');
  const [terminalLayout, setTerminalLayout] = useState(DEFAULT_TERMINAL_LAYOUT);
  const [layoutHydrated, setLayoutHydrated] = useState(false);
  const [desktopLayout, setDesktopLayout] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [draggingPanel, setDraggingPanel] = useState<TerminalPanel | null>(null);
  const [dropTarget, setDropTarget] = useState<TerminalPanel | null>(null);
  const [layoutAnnouncement, setLayoutAnnouncement] = useState('');
  const [workspaceHeight, setWorkspaceHeight] = useState(DEFAULT_TERMINAL_LAYOUT.workspaceHeight);
  const [activityHeight, setActivityHeight] = useState(DEFAULT_TERMINAL_LAYOUT.activityHeight);
  const [mobileChartHeight, setMobileChartHeight] = useState(DEFAULT_TERMINAL_LAYOUT.mobileChartHeight);
  const chartWorkspaceRef = useRef<HTMLDivElement>(null);
  const [chartFullscreen, setChartFullscreen] = useState(false);
  const watchlist = useWatchlist((s) => s.ids);
  const watchlistHydrated = useWatchlist((s) => s.hydrated);
  const hydrateWatchlist = useWatchlist((s) => s.hydrate);
  const toggleWatchlist = useWatchlist((s) => s.toggle);

  useEffect(() => { hydrateWatchlist(); }, [hydrateWatchlist]);
  useEffect(() => {
    const saved = loadTerminalLayout();
    setTerminalLayout(saved);
    setWorkspaceHeight(hasSavedTerminalLayout()
      ? saved.workspaceHeight
      : Math.min(840, Math.max(480, Math.round(window.innerHeight * 0.76))));
    setActivityHeight(saved.activityHeight);
    setMobileChartHeight(saved.mobileChartHeight);
    setLayoutHydrated(true);
    const media = window.matchMedia('(min-width: 1280px)');
    const update = () => {
      setDesktopLayout(media.matches);
      setViewportWidth(window.innerWidth);
    };
    update();
    media.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      media.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  useEffect(() => {
    if (!layoutHydrated) return;
    saveTerminalLayout({ ...terminalLayout, workspaceHeight, activityHeight, mobileChartHeight });
  }, [terminalLayout, workspaceHeight, activityHeight, mobileChartHeight, layoutHydrated]);
  useEffect(() => {
    const updateDefaultHeight = () => {
      setWorkspaceHeight((height) => Math.min(840, Math.max(400, Math.min(height, Math.round(window.innerHeight * 0.9)))));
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

  const resizePanelWidth = useCallback((panel: 'watchlist' | 'market' | 'ticket', event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const initial = terminalLayout.widths[panel];
    const move = (moveEvent: PointerEvent) => {
      const bounds = panel === 'market' ? [220, 440] : panel === 'ticket' ? [300, 480] : [128, 260];
      const value = Math.min(bounds[1], Math.max(bounds[0], initial + moveEvent.clientX - startX));
      setTerminalLayout((layout) => ({ ...layout, widths: { ...layout.widths, [panel]: value } }));
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop, { once: true });
    window.addEventListener('pointercancel', stop, { once: true });
  }, [terminalLayout.widths]);

  const resizeActivity = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startY = event.clientY;
    const initial = activityHeight;
    const move = (moveEvent: PointerEvent) => setActivityHeight(Math.min(560, Math.max(220, initial + moveEvent.clientY - startY)));
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop, { once: true });
    window.addEventListener('pointercancel', stop, { once: true });
  }, [activityHeight]);

  const resizeMobileChart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startY = event.clientY;
    const initial = mobileChartHeight;
    const move = (moveEvent: PointerEvent) => setMobileChartHeight(Math.min(600, Math.max(260, initial + moveEvent.clientY - startY)));
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop, { once: true });
    window.addEventListener('pointercancel', stop, { once: true });
  }, [mobileChartHeight]);

  const beginPanelDrag = (panel: TerminalPanel, event: ReactDragEvent<HTMLElement>) => {
    setDraggingPanel(panel);
    setDropTarget(null);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', panel);
  };
  const dropPanel = (target: TerminalPanel, event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    const source = draggingPanel ?? event.dataTransfer.getData('text/plain') as TerminalPanel;
    const isMovable = (panel: TerminalPanel) => REORDERABLE_TERMINAL_PANELS.includes(panel as (typeof REORDERABLE_TERMINAL_PANELS)[number]);
    if (source && source !== target && isMovable(source) && isMovable(target)) {
      const leftPanelOrder = terminalLayout.order.filter(isMovable);
      const order = moveTerminalPanel(terminalLayout.order, source, leftPanelOrder.indexOf(target));
      setTerminalLayout((layout) => ({ ...layout, order }));
      setLayoutAnnouncement(`${source} moved in the workspace.`);
    }
    setDraggingPanel(null);
    setDropTarget(null);
  };
  const movePanelByKeyboard = (panel: TerminalPanel, delta: -1 | 1, event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || !desktopLayout) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (!REORDERABLE_TERMINAL_PANELS.includes(panel as (typeof REORDERABLE_TERMINAL_PANELS)[number])) return;
    event.preventDefault();
    const leftPanelOrder = terminalLayout.order.filter((item) => REORDERABLE_TERMINAL_PANELS.includes(item as (typeof REORDERABLE_TERMINAL_PANELS)[number]));
    const target = Math.min(leftPanelOrder.length - 1, Math.max(0, leftPanelOrder.indexOf(panel) + delta));
    const order = moveTerminalPanel(terminalLayout.order, panel, target);
    setTerminalLayout((layout) => ({ ...layout, order }));
    const position = order.filter((item) => REORDERABLE_TERMINAL_PANELS.includes(item as (typeof REORDERABLE_TERMINAL_PANELS)[number])).indexOf(panel) + 1;
    setLayoutAnnouncement(`${panel} moved to position ${position} of ${REORDERABLE_TERMINAL_PANELS.length}.`);
  };
  const panelOrder = (panel: TerminalPanel) => {
    if (!desktopLayout) return ({ watchlist: 1, chart: 2, ticket: 3, market: 4, activity: 6 })[panel];
    if (REORDERABLE_TERMINAL_PANELS.includes(panel as (typeof REORDERABLE_TERMINAL_PANELS)[number])) {
      return terminalLayout.order.filter((item) => REORDERABLE_TERMINAL_PANELS.includes(item as (typeof REORDERABLE_TERMINAL_PANELS)[number])).indexOf(panel as (typeof REORDERABLE_TERMINAL_PANELS)[number]);
    }
    if (panel === 'ticket') return 1;
    return REORDERABLE_TERMINAL_PANELS.length + 1;
  };
  const gridGap = 1;
  const availablePanelWidth = Math.min(1920, viewportWidth || 1280) - 32 - gridGap * 3 - 500;
  const fittedWidths = fitTerminalWidths(terminalLayout.widths, availablePanelWidth);
  const desktopWorkspaceColumns = terminalLayout.order.filter((panel) => REORDERABLE_TERMINAL_PANELS.includes(panel as (typeof REORDERABLE_TERMINAL_PANELS)[number])).map((panel) => {
    if (panel === 'watchlist') return `${fittedWidths.watchlist}px`;
    if (panel === 'market') return `${fittedWidths.market}px`;
    return 'minmax(500px, 1.8fr)';
  }).join(' ');
  const desktopColumns = `minmax(0, 1fr) ${fittedWidths.ticket}px`;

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
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4 text-center" role="status" aria-live="polite">
        <Spinner size="lg" />
        <p className="text-sm text-text-muted">Loading markets from Polymarket Perps…</p>
        <p className="max-w-xs text-xs text-text-dim">No prices are shown until the venue responds.</p>
      </div>
    );
  }

  const gap = 'gap-2';
  const chartLineSet = chartLines(market.id, positions, openOrders, (n) => fmtPrice(n, market.priceDecimals ?? 2));

  if (isMobile) {
    return (
      <MobileTerminal
        market={market}
        candles={candles}
        candleSnapshot={activeCandleSnapshot}
        chartInterval={chartInterval}
        onIntervalChange={handleIntervalChange}
        onRetryCandles={() => setCandleRetry((retry) => retry + 1)}
        chartLines={chartLineSet}
        orderBook={orderBook}
        bookUpdatedAt={bookUpdatedAt}
        depthFeedLive={depthFeedLive}
        recentTrades={recentTrades}
        positions={visiblePositions}
      />
    );
  }
  const mobileFavorites = watchlistHydrated
    ? watchlist.filter((id) => id !== market.id).map((id) => markets.find((item) => item.id === id)).filter((item): item is Market => Boolean(item))
    : [];

  const watchlistPanel = (
          <aside
            aria-label="Favorite markets"
            onDragOver={(event) => { event.preventDefault(); setDropTarget('watchlist'); }}
            onDrop={(event) => dropPanel('watchlist', event)}
            onDragEnd={() => { setDraggingPanel(null); setDropTarget(null); }}
            style={{ width: desktopLayout ? `${fittedWidths.watchlist}px` : undefined, order: panelOrder('watchlist') }}
            className={clsx(styles.watchlist, 'relative hidden min-w-0 shrink-0 gap-1.5 overflow-auto scrollbar-none rounded-xl border border-white/[0.08] bg-surface p-1.5 xl:flex xl:h-full xl:flex-col xl:overflow-y-auto xl:overflow-x-hidden', draggingPanel === 'watchlist' && 'opacity-60', dropTarget === 'watchlist' && draggingPanel && 'ring-2 ring-inset ring-brand/60')}
          >
            <div
              role="separator"
              aria-label="Resize watchlist width"
              aria-orientation="vertical"
              aria-valuemin={128}
              aria-valuemax={260}
              aria-valuenow={fittedWidths.watchlist}
              tabIndex={0}
              onPointerDown={(event) => resizePanelWidth('watchlist', event)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight') setTerminalLayout((layout) => ({ ...layout, widths: { ...layout.widths, watchlist: Math.min(260, layout.widths.watchlist + 12) } }));
                if (event.key === 'ArrowLeft') setTerminalLayout((layout) => ({ ...layout, widths: { ...layout.widths, watchlist: Math.max(128, layout.widths.watchlist - 12) } }));
              }}
              className="absolute right-0 top-1/2 z-10 hidden h-14 w-1.5 -translate-y-1/2 touch-none cursor-col-resize rounded-full bg-white/10 hover:bg-brand/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand xl:block"
              title="Drag to resize watchlist"
            />
            <div className="hidden w-full items-center justify-between px-2 pb-1 pt-0.5 xl:flex">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-dim">Watchlist</span>
              <div className="flex items-center gap-1">
                <Star aria-hidden="true" size={12} className="text-text-dim" />
                <PanelDragHandle panel="watchlist" disabled={!desktopLayout} onStart={beginPanelDrag} onKeyDown={movePanelByKeyboard} />
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.035] p-1.5 xl:w-full xl:justify-between xl:p-2">
              <div className="flex min-w-0 items-center gap-2 xl:flex-1">
                <MarketIcon market={market} className="h-7 w-7 shrink-0 rounded-md" />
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
          </aside>
  );

  return (
    <div className={clsx(styles.terminal, 'w-full max-w-none mx-auto px-2 sm:px-3 xl:px-4 py-2 sm:py-3 pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:pb-20 xl:pb-6', compact && 'text-data')}>
      {/*
        The visible title is MarketSwitcher, a dropdown button, so the primary
        screen in the app had no h1 at all. Screen-reader users landed on an
        untitled page. Visually hidden because the market name is already
        rendered in the switcher.
      */}
      <h1 className="sr-only">{market.symbol} perpetual futures — The Terminal</h1>

      <MarketHeader market={market} />

      {mobileFavorites.length > 0 && (
        <nav aria-label="Favorite markets" className="mt-2.5 flex gap-2 overflow-x-auto scrollbar-none pb-0.5 xl:hidden">
          {mobileFavorites.map((favorite) => (
            <Link
              key={favorite.id}
              href={`/trade/${favorite.id}`}
              className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-2.5 text-xs font-medium text-text-muted transition-colors active:bg-white/[0.07] active:text-white focus-ring"
              aria-label={`Switch to ${favorite.symbol}, ${favorite.change24h >= 0 ? 'up' : 'down'} ${Math.abs(favorite.change24h).toFixed(1)} percent`}
            >
              <MarketIcon market={favorite} className="h-6 w-6 rounded-md" />
              <span>{favorite.symbol}</span>
              <span className={clsx('font-data tabular-nums', favorite.change24h >= 0 ? 'text-green' : 'text-red')}>
                {favorite.change24h >= 0 ? '+' : ''}{favorite.change24h.toFixed(1)}%
              </span>
            </Link>
          ))}
        </nav>
      )}

      {/* Mobile remains a single scrolling stack. Desktop separates the left
          chart workspace from the pinned order-ticket column. */}
      <div
        style={{
          '--terminal-workspace-height': `${workspaceHeight}px`,
          gridTemplateColumns: desktopLayout ? desktopColumns : 'minmax(0, 1fr)',
        } as CSSProperties}
        className={clsx(styles.workspace, 'grid grid-cols-1 xl:grid-flow-row xl:items-start mt-2 min-w-0 gap-2 xl:gap-px', gap)}
      >
        {/* At desktop sizes activity follows the chart/book inside this column,
            so the taller order ticket cannot leave an empty workspace row. */}
        <div
          style={desktopLayout ? {
            order: 0,
            gridTemplateColumns: desktopWorkspaceColumns,
            gridTemplateRows: `${workspaceHeight}px 12px ${activityHeight}px`,
            columnGap: gridGap,
            rowGap: 0,
          } : undefined}
          className={clsx('contents xl:col-start-1 xl:row-start-1 xl:grid xl:min-w-0 xl:self-start xl:items-stretch', styles.panels)}
        >
          {watchlistPanel}
          <div
            ref={chartWorkspaceRef}
            onDragOver={(event) => { event.preventDefault(); setDropTarget('chart'); }}
            onDrop={(event) => dropPanel('chart', event)}
            onDragEnd={() => { setDraggingPanel(null); setDropTarget(null); }}
            style={{ order: panelOrder('chart'), height: chartFullscreen ? undefined : desktopLayout ? workspaceHeight : mobileChartHeight, gridColumn: chartFullscreen ? '1 / -1' : undefined }}
            className={clsx(
              'order-1 min-w-0 overflow-hidden xl:order-none',
              draggingPanel === 'chart' && 'opacity-60',
              dropTarget === 'chart' && draggingPanel && 'ring-2 ring-inset ring-brand/60',
              chartFullscreen
                ? 'fixed inset-0 z-[100] grid grid-rows-1 bg-[#08090b] p-2 sm:p-3'
                : 'min-h-[260px] shrink-0 xl:h-[var(--terminal-workspace-height)]',
            )}
          >
            <Card
                className={clsx(
                  'h-full min-h-0 min-w-0 overflow-hidden terminal-panel !rounded-[var(--radius-panel)]',
                  chartFullscreen && 'pt-12',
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
                  dragHandle={<PanelDragHandle panel="chart" disabled={!desktopLayout || chartFullscreen} onStart={beginPanelDrag} onKeyDown={movePanelByKeyboard} />}
                  isFullscreen={chartFullscreen}
                  lines={chartLineSet}
                />
            </Card>
          </div>

          <div
            role="separator"
            aria-label="Resize chart height"
            aria-orientation="horizontal"
            aria-valuemin={260}
            aria-valuemax={600}
            aria-valuenow={Math.round(mobileChartHeight)}
            tabIndex={0}
            onPointerDown={resizeMobileChart}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') setMobileChartHeight((height) => Math.min(600, height + 20));
              if (event.key === 'ArrowUp') setMobileChartHeight((height) => Math.max(260, height - 20));
            }}
            style={{ order: 2.5 }}
            className="flex h-3 touch-none cursor-row-resize items-center justify-center xl:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            title="Drag or use arrow keys to resize chart"
          >
            <span className="flex h-1 w-12 items-center justify-center rounded-full bg-white/[0.12] transition-all hover:w-16 hover:bg-brand/60" />
          </div>

          <div
            onDragOver={(event) => { event.preventDefault(); setDropTarget('market'); }}
            onDrop={(event) => dropPanel('market', event)}
            onDragEnd={() => { setDraggingPanel(null); setDropTarget(null); }}
            style={{ order: panelOrder('market'), height: desktopLayout ? workspaceHeight : undefined }}
            className={clsx('relative min-w-0 xl:flex xl:flex-col', draggingPanel === 'market' && 'opacity-60', dropTarget === 'market' && draggingPanel && 'ring-2 ring-inset ring-brand/60')}
          >
          <div className="hidden h-5 shrink-0 items-center justify-center xl:flex">
            <PanelDragHandle panel="market" disabled={!desktopLayout} onStart={beginPanelDrag} onKeyDown={movePanelByKeyboard} />
          </div>
          <Card
            className="order-3 flex min-w-0 flex-col terminal-panel !rounded-[var(--radius-panel)] h-[300px] sm:h-[360px] xl:h-auto xl:min-h-0 xl:flex-1 xl:order-none"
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
            aria-label="Resize market panel width"
            aria-orientation="vertical"
            aria-valuemin={220}
            aria-valuemax={440}
            aria-valuenow={fittedWidths.market}
            tabIndex={0}
            onPointerDown={(event) => resizePanelWidth('market', event)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight') setTerminalLayout((layout) => ({ ...layout, widths: { ...layout.widths, market: Math.min(440, layout.widths.market + 16) } }));
              if (event.key === 'ArrowLeft') setTerminalLayout((layout) => ({ ...layout, widths: { ...layout.widths, market: Math.max(220, layout.widths.market - 16) } }));
            }}
            className="absolute right-0 top-1/2 z-10 hidden h-16 w-2 -translate-y-1/2 touch-none cursor-col-resize rounded-full bg-white/10 hover:bg-brand/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand xl:block"
            title="Drag to resize market data panel"
          />
          </div>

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
            style={{ order: panelOrder('activity'), gridColumn: '1 / -1', gridRow: desktopLayout ? 2 : undefined }}
            className="order-4 hidden h-3 touch-none cursor-row-resize items-center justify-center xl:flex xl:order-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            title="Drag to resize the chart and market panels"
          >
            <span className="flex h-1 w-12 items-center justify-center rounded-full bg-white/[0.12] transition-all hover:w-16 hover:bg-brand/60" />
          </div>

          <div
            onDragOver={(event) => { event.preventDefault(); setDropTarget('activity'); }}
            onDrop={(event) => dropPanel('activity', event)}
            onDragEnd={() => { setDraggingPanel(null); setDropTarget(null); }}
            style={{ order: desktopLayout ? REORDERABLE_TERMINAL_PANELS.length + 2 : panelOrder('activity') + 1, gridColumn: '1 / -1', gridRow: desktopLayout ? 3 : undefined, height: desktopLayout ? activityHeight : undefined }}
            className="relative min-w-0"
          >
          <Card className={clsx('order-5 h-full min-w-0 overflow-hidden terminal-panel !rounded-[var(--radius-panel)] xl:order-none', compact && 'text-xs')} padding={false}>
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-text-dim">Account activity</span>
              </div>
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
            <div className="h-full min-h-0 min-w-0 overflow-auto">
              {bottomPanel === 'positions' && <PositionsTable positions={visiblePositions} embedded />}
              {bottomPanel === 'orders' && <OpenOrdersPanel marketId={scopedMarketId} />}
              {bottomPanel === 'history' && <OrderHistoryPanel key={scopedMarketId ?? 'all-markets'} marketId={scopedMarketId} />}
              {bottomPanel === 'fills' && <FillsPanel key={scopedMarketId ?? 'all-markets'} marketId={scopedMarketId} priceDecimals={market.priceDecimals} />}
            </div>
          </Card>
          <div
            role="separator"
            aria-label="Resize account activity height"
            aria-orientation="horizontal"
            aria-valuemin={220}
            aria-valuemax={560}
            aria-valuenow={Math.round(activityHeight)}
            tabIndex={0}
            onPointerDown={resizeActivity}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') setActivityHeight((height) => Math.min(560, height + 20));
              if (event.key === 'ArrowUp') setActivityHeight((height) => Math.max(220, height - 20));
            }}
            className="absolute bottom-0 left-1/2 z-10 hidden h-2 w-20 -translate-x-1/2 cursor-row-resize rounded-full bg-white/15 hover:bg-brand/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand xl:block"
            title="Drag to resize account activity"
          />
          </div>

        </div>

        {/* Trade — follows the chart on mobile; occupies a dedicated right
            column on desktop and no longer determines the left workspace height. */}
        <div
          id="order-ticket"
          style={{ order: panelOrder('ticket'), gridColumn: desktopLayout ? 2 : undefined, gridRow: desktopLayout ? 1 : undefined }}
          className={clsx(styles.ticket, 'relative order-2 min-w-0 scroll-mt-20 xl:col-start-2 xl:row-start-1 xl:self-start')}
        >
          <PanelTabs
            tabs={[{ id: 'standard', label: 'Standard' }, { id: 'advanced', label: 'Advanced' }]}
            active={orderEntryMode}
            onChange={(id) => setOrderEntryMode(id as 'standard' | 'advanced')}
            fill
            label="Order entry mode"
            className="rounded-t-[var(--radius-panel)] border-x border-t border-border"
          />
          <section role="tabpanel" aria-label="Standard order" hidden={orderEntryMode !== 'standard'}>
            <TradePanel market={market} compact={compact} onSwitchBottomPanel={setBottomPanel} actionsEnabled={orderEntryMode === 'standard'} />
          </section>
          <section role="tabpanel" aria-label="Advanced orders" hidden={orderEntryMode !== 'advanced'}>
            <AdvancedOrders market={market} />
          </section>
          <div
            role="separator"
            aria-label="Resize order ticket width"
            aria-orientation="vertical"
            aria-valuemin={300}
            aria-valuemax={480}
            aria-valuenow={fittedWidths.ticket}
            tabIndex={0}
            onPointerDown={(event) => resizePanelWidth('ticket', event)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight') setTerminalLayout((layout) => ({ ...layout, widths: { ...layout.widths, ticket: Math.min(480, layout.widths.ticket + 16) } }));
              if (event.key === 'ArrowLeft') setTerminalLayout((layout) => ({ ...layout, widths: { ...layout.widths, ticket: Math.max(300, layout.widths.ticket - 16) } }));
            }}
            className="absolute right-0 top-1/2 z-10 hidden h-16 w-2 -translate-y-1/2 touch-none cursor-col-resize rounded-full bg-white/10 hover:bg-brand/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand xl:block"
            title="Drag to resize order ticket"
          />
        </div>

      </div>

      <div className="sr-only" aria-live="polite" aria-atomic="true">{layoutAnnouncement}</div>

      {orderEntryMode === 'standard' && <MobileTradeBar ticketId="order-ticket" />}
    </div>
  );
}
