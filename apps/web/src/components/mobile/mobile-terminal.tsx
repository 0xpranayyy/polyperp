'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { Candle, Market, Position, OrderBook, Trade } from '@polyperp/shared';
import { PriceChart, type ChartInterval } from '@/components/price-chart';
import { OrderBookPanel, TradesPanel } from '@/components/orderbook';
import { PositionsTable } from '@/components/positions-table';
import { OpenOrdersPanel } from '@/components/open-orders';
import { FillsPanel } from '@/components/fills-panel';
import { Card, Tabs } from '@/components/ui';
import { useStore } from '@/lib/store';
import { EMPTY_OPEN_ORDERS, useOpenOrdersStore } from '@/lib/open-orders';
import type { ChartLine } from '@/lib/trading-tools';
import type { ChartDataSnapshot } from '@/lib/chart-data';
import { MobileMarketBar, MobileMarketStats } from './mobile-market-bar';
import { MobileOrderSheet } from './mobile-order-sheet';

type TabId = 'chart' | 'book' | 'positions' | 'orders';

/**
 * The trading terminal on a phone.
 *
 * The desktop workspace is a resizable multi-panel grid. Stacked into one
 * column it becomes a ~2,300px scroll in which the order ticket's decisive
 * numbers — notional, margin and liquidation price — and its submit button sit
 * below the fold behind the fixed navigation. Nobody can hold a position's
 * risk in mind while scrolling past it.
 *
 * So the phone gets its own arrangement of the same parts: the market and its
 * live price stay pinned, one surface is on screen at a time, and the order
 * ticket is a sheet raised deliberately from a Long/Short bar rather than a
 * region of the page you can scroll past by accident.
 *
 * Every panel here is the component the desktop terminal uses, and the ticket
 * is the same TradePanel. No market data, risk calculation or order path is
 * reimplemented for mobile.
 */
export function MobileTerminal({
  market,
  candles,
  candleSnapshot,
  chartInterval,
  onIntervalChange,
  onRetryCandles,
  chartLines,
  orderBook,
  bookUpdatedAt,
  depthFeedLive,
  recentTrades,
  positions,
}: {
  market: Market;
  candles: Candle[];
  candleSnapshot: ChartDataSnapshot | null;
  chartInterval: ChartInterval;
  onIntervalChange: (interval: ChartInterval) => void;
  onRetryCandles: () => void;
  chartLines: ChartLine[];
  orderBook: OrderBook | null;
  bookUpdatedAt: number | null;
  depthFeedLive: boolean;
  recentTrades: Trade[];
  positions: Position[];
}) {
  const [tab, setTab] = useState<TabId>('chart');
  const [flow, setFlow] = useState<'book' | 'trades'>('book');
  const [history, setHistory] = useState<'open' | 'fills'>('open');
  const [sheetSide, setSheetSide] = useState<'buy' | 'sell' | null>(null);
  const mobileChartRef = useRef<HTMLDivElement>(null);
  const [chartFullscreen, setChartFullscreen] = useState(false);

  useEffect(() => {
    const syncFullscreen = () => setChartFullscreen(document.fullscreenElement === mobileChartRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const toggleChartFullscreen = useCallback(() => {
    const chart = mobileChartRef.current;
    if (!chart) return;
    if (document.fullscreenElement === chart) {
      void document.exitFullscreen();
    } else {
      void chart.requestFullscreen().catch(() => { /* Browser policy can deny fullscreen. */ });
    }
  }, []);

  const token = useStore((s) => s.token);
  const wallet = useStore((s) => s.wallet);
  const setOrderPrefill = useStore((s) => s.setOrderPrefill);
  const openOrders = useOpenOrdersStore((s) =>
    s.accountKey === (token?.toLowerCase() ?? null) ? s.orders : EMPTY_OPEN_ORDERS);
  const marketOrders = openOrders.filter((o) => o.marketId === market.id);

  // A tapped book price is a limit price. Raise the ticket with it rather than
  // scrolling somewhere, so the tap has a visible result.
  const handleBookPrice = (price: number, side: 'buy' | 'sell') => {
    setOrderPrefill({ price, side });
    setSheetSide(side);
  };

  // Leaving the market closes the ticket: a sheet that outlived its market
  // could submit against a symbol the user is no longer looking at.
  useEffect(() => { setSheetSide(null); }, [market.id]);

  const tabs: { id: TabId; label: string }[] = [
    { id: 'chart', label: 'Chart' },
    { id: 'book', label: 'Book' },
    { id: 'positions', label: positions.length > 0 ? `Positions · ${positions.length}` : 'Positions' },
    { id: 'orders', label: marketOrders.length > 0 ? `Orders · ${marketOrders.length}` : 'Orders' },
  ];

  return (
    // Exactly one screen tall, so the open panel fills whatever the navigation,
    // the market bar and the Long/Short bar leave. A minimum height would not
    // do: the order book is over a thousand pixels of rows, and it would push
    // the page — and the action bar's reserved space — off the bottom. Bounded
    // here, each panel scrolls inside itself instead.
    <div className="flex h-[calc(100dvh-var(--app-nav-h))] flex-col px-2 pb-[calc(10.75rem+env(safe-area-inset-bottom))]">
      <h1 className="sr-only">{market.symbol} perpetual futures — The Terminal</h1>

      {/* The market, its price and the tab bar travel together: whichever panel
          is open, the reader can always see what they are looking at. */}
      <div className="sticky top-[var(--app-nav-h)] z-30 -mx-2 border-b border-white/[0.07] bg-bg/95 px-2 pb-2 backdrop-blur-xl supports-[backdrop-filter]:bg-bg/85">
        <MobileMarketBar market={market} />
        <div className="mt-2">
          <Tabs fill size="sm" label="Terminal panels" tabs={tabs} active={tab} onChange={(id) => setTab(id as TabId)} />
        </div>
      </div>

      <div className="mt-2 flex min-h-0 flex-1 flex-col">
        {tab === 'chart' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <MobileMarketStats market={market} />
            <div ref={mobileChartRef} className="mobile-chart-fullscreen min-h-0 flex-1">
              <Card className="h-full min-h-0 overflow-hidden terminal-panel !rounded-[var(--radius-panel)]" padding={false}>
                <PriceChart
                  candles={candles}
                  symbol={market.symbol}
                  interval={chartInterval}
                  onIntervalChange={onIntervalChange}
                  dataStatus={candleSnapshot?.status ?? 'loading'}
                  dataError={candleSnapshot?.error ?? null}
                  onRetry={onRetryCandles}
                  onToggleFullscreen={toggleChartFullscreen}
                  isFullscreen={chartFullscreen}
                  lines={chartLines}
                />
              </Card>
            </div>
          </div>
        )}

        {tab === 'book' && (
          <Card className="flex min-h-0 flex-1 flex-col overflow-hidden terminal-panel !rounded-[var(--radius-panel)]" padding={false}>
            <div className="shrink-0 border-b border-border p-2">
              <Tabs
                fill
                size="sm"
                label="Market depth or trade flow"
                tabs={[{ id: 'book', label: 'Order book' }, { id: 'trades', label: 'Recent trades' }]}
                active={flow}
                onChange={(id) => setFlow(id as 'book' | 'trades')}
              />
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {flow === 'book' ? (
                <OrderBookPanel
                  book={orderBook}
                  onPriceClick={handleBookPrice}
                  updatedAt={bookUpdatedAt}
                  live={depthFeedLive}
                  priceDecimals={market.priceDecimals}
                  quantityDecimals={market.quantityDecimals}
                  tickSize={market.tickSize}
                />
              ) : (
                <TradesPanel
                  trades={recentTrades}
                  markPrice={market.markPrice}
                  priceDecimals={market.priceDecimals}
                  quantityDecimals={market.quantityDecimals}
                />
              )}
            </div>
          </Card>
        )}

        {tab === 'positions' && (
          <div className="-mx-2 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-2 pb-2">
            <PositionsTable positions={positions} />
            {positions.length > 0 && (
              <p className="px-1 text-[11px] leading-relaxed text-text-dim">
                Close and reduce actions submit real reduce-only orders to Polymarket Perps.
              </p>
            )}
          </div>
        )}

        {tab === 'orders' && (
          <div className="-mx-2 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-2 pb-2">
            <Tabs
              fill
              size="sm"
              label="Order view"
              tabs={[{ id: 'open', label: 'Open orders' }, { id: 'fills', label: 'Recent fills' }]}
              active={history}
              onChange={(id) => setHistory(id as 'open' | 'fills')}
            />
            <Card padding={false} className="overflow-hidden terminal-panel !rounded-[var(--radius-panel)]">
              {history === 'open'
                ? <OpenOrdersPanel marketId={market.id} />
                : <FillsPanel marketId={market.id} priceDecimals={market.priceDecimals} />}
            </Card>
            <p className="px-1 text-[11px] leading-relaxed text-text-dim">
              Status is read back from Polymarket. If a submission is still pending, refresh before sending a replacement.
            </p>
          </div>
        )}
      </div>

      {/* Order entry is a deliberate act: it takes a tap on a side, and the
          ticket arrives as a sheet over the market rather than as more page. */}
      <div
        className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 px-3"
        role="group"
        aria-label="Open the order ticket"
      >
        <div className="mx-auto max-w-[34rem] rounded-[10px] border border-border bg-surface/95 p-2 shadow-float backdrop-blur-xl">
          <p className="px-1 pb-1.5 text-[10px] text-text-dim">
            Available{' '}
            <span className="font-data tabular-nums text-text-muted">
              {wallet ? `$${wallet.availableBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '—'}
            </span>
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(['buy', 'sell'] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => setSheetSide(side)}
                className={clsx(
                  'h-12 rounded-md text-[15px] font-semibold text-black transition-[filter,transform] focus-ring active:scale-[0.99] active:brightness-95 motion-reduce:transition-none motion-reduce:active:scale-100',
                  side === 'buy' ? 'bg-green' : 'bg-red',
                )}
              >
                {side === 'buy' ? 'Long' : 'Short'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <MobileOrderSheet
        market={market}
        side={sheetSide}
        onClose={() => setSheetSide(null)}
        onPlaced={() => setTab('positions')}
      />
    </div>
  );
}
