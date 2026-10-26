'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import type { Order } from '@polyperp/shared';
import { RefreshCw, History } from 'lucide-react';
import { EmptyState } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { ConnectPrompt } from './connect-prompt';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { usePriceDecimals } from '@/hooks/use-price-decimals';
import { fmtPrice } from '@/lib/format-market';
import { MarketIcon } from '@/components/market-icon';

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function formatTimestamp(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString();
}

function statusLabel(status: Order['status']) {
  return status === 'close_only' ? 'Close only' : status === 'settled' ? 'Settled' : status[0].toUpperCase() + status.slice(1);
}

export function OrderHistoryPanel({ marketId }: { marketId?: string }) {
  const token = useStore((s) => s.token);
  const markets = useStore((s) => s.markets);
  const decimalsFor = usePriceDecimals();
  const [orders, setOrders] = useState<Order[]>([]);
  const [initialRange, setInitialRange] = useState<{ start: number; end: number } | null>(null);
  const [oldestStart, setOldestStart] = useState<number | null>(null);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const requestVersion = useRef(0);

  const fetchRange = useCallback(async (start: number, end: number) => {
    if (!token) return [];
    return api.getOrderHistory(token, start, end, marketId);
  }, [token, marketId]);

  const loadInitial = useCallback(async () => {
    if (!token) return;
    const version = ++requestVersion.current;
    const end = Date.now();
    const start = end - WINDOW_MS;
    setInitialRange({ start, end });
    setStatus('loading');
    setError(null);
    try {
      const result = await fetchRange(start, end);
      if (version !== requestVersion.current) return;
      setOrders(result);
      setOldestStart(start);
      setStatus('success');
    } catch {
      if (version !== requestVersion.current) return;
      setStatus('error');
      setError('Order history could not be loaded from Polymarket.');
    }
  }, [token, fetchRange]);

  useEffect(() => {
    setOrders([]);
    setOldestStart(null);
    void loadInitial();
    return () => { requestVersion.current += 1; };
  }, [loadInitial]);

  useEffect(() => {
    const onOrders = () => { void loadInitial(); };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void loadInitial();
    };
    window.addEventListener('perpsx:orders', onOrders);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('perpsx:orders', onOrders);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadInitial]);

  const loadOlder = async () => {
    if (!oldestStart || loadingOlder || !token) return;
    const end = oldestStart - 1;
    const start = end - WINDOW_MS;
    const version = requestVersion.current;
    setLoadingOlder(true);
    setError(null);
    try {
      const result = await fetchRange(start, end);
      if (version !== requestVersion.current) return;
      setOrders((current) => {
        const byId = new Map(current.map((order) => [order.id, order]));
        for (const order of result) byId.set(order.id, order);
        return [...byId.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      });
      setOldestStart(start);
    } catch {
      if (version === requestVersion.current) setError('Older orders could not be loaded. You can retry.');
    } finally {
      if (version === requestVersion.current) setLoadingOlder(false);
    }
  };

  const dateRange = useMemo(() => initialRange
    ? `${new Date(initialRange.start).toLocaleDateString()} – ${new Date(initialRange.end).toLocaleDateString()}`
    : '', [initialRange]);

  if (!token) return <div className="px-4 py-10 text-center"><ConnectPrompt /></div>;
  if (status === 'loading' && orders.length === 0) return <div className="px-4 py-8 text-center text-sm text-text-muted" role="status">Loading order history from Polymarket…</div>;
  if (status === 'error' && orders.length === 0) return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <p className="text-sm text-red-300" role="alert">{error}</p>
      <Button variant="secondary" size="sm" onClick={() => void loadInitial()}><RefreshCw size={14} className="mr-2" />Retry</Button>
    </div>
  );

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
        <span className="text-xs text-text-dim">{dateRange ? `Exchange records · ${dateRange}` : 'Exchange records'}{status === 'loading' && <span role="status"> · Refreshing</span>}</span>
        <Button variant="ghost" size="sm" onClick={() => void loadInitial()}><RefreshCw size={14} className="mr-2" />Refresh</Button>
      </div>
      {error && <p className="px-4 py-2 text-xs text-amber-300" role="alert">{error}</p>}
      {orders.length === 0 ? (
        <EmptyState icon={History} title="No completed orders in this period" description="Completed, cancelled, expired, and rejected orders appear here. Open or partially filled orders remain under Open Orders." />
      ) : (
        <div className="max-h-[360px] divide-y divide-border overflow-y-auto">
          {orders.map((order) => {
            const market = markets.find((item) => item.id === order.marketId);
            return <div key={order.id} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-xs hover:bg-surface-2/40">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <div className="flex min-w-0 items-center gap-2">
                  <MarketIcon market={market} symbol={market ? undefined : `Instrument ${order.marketId}`} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-white">{market?.symbol ?? `Instrument ${order.marketId}`}</span>
                    {market?.name && <span className="block truncate text-text-dim">{market.name}</span>}
                  </span>
                </div>
                <span className={clsx('font-semibold', order.side === 'buy' ? 'text-green' : 'text-red')}>{order.side === 'buy' ? 'Buy' : 'Sell'}</span>
                <span className="rounded-full border border-border px-2 py-0.5 text-text-muted" title={order.venueStatus ? `Polymarket status: ${order.venueStatus}` : undefined}>
                  {statusLabel(order.status)}
                </span>
                <span className="text-text-dim">{order.timeInForce}</span>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 tabular-nums text-text-muted">
                <span>${fmtPrice(order.price, decimalsFor(order.marketId))}</span>
                <span>{order.filledSize}/{order.size} filled</span>
                <span className="text-text-dim" title={`Submitted ${formatTimestamp(order.createdAt)}`}>Updated {formatTimestamp(order.updatedAt)}</span>
                <span className="text-text-dim" title={`Exchange order ${order.id}`}>ID {order.id}</span>
              </div>
            </div>;
          })}
        </div>
      )}
      <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2">
        <span className="text-xs text-text-dim">History is fetched from the connected Polymarket Perps account.</span>
        <Button variant="ghost" size="sm" onClick={() => void loadOlder()} disabled={!oldestStart || loadingOlder}>
          {loadingOlder ? 'Loading…' : 'Load 7 days older'}
        </Button>
      </div>
    </div>
  );
}
