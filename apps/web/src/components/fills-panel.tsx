'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Receipt, RefreshCw } from 'lucide-react';
import clsx from 'clsx';
import { EmptyState } from '@/components/ui';
import { Button } from '@/components/ui/button';
import type { Fill } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { ConnectPrompt } from './connect-prompt';
import { MarketIcon } from '@/components/market-icon';
import { usePriceDecimals } from '@/hooks/use-price-decimals';
import { accountScopeKey } from '@/lib/account-scope';

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export function FillsPanel({ marketId, priceDecimals = 2 }: { marketId?: string; priceDecimals?: number }) {
  const decimalsFor = usePriceDecimals();
  const token = useStore((s) => s.token);
  const markets = useStore((s) => s.markets);
  const [fills, setFills] = useState<Fill[]>([]);
  const loadedAccountKey = useRef<string | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestVersion = useRef(0);

  const loadFirstPage = useCallback(async () => {
    if (!token) return;
    const version = ++requestVersion.current;
    const accountKey = accountScopeKey(token)!;
    if (loadedAccountKey.current !== accountKey) {
      loadedAccountKey.current = accountKey;
      setFills([]);
      setCursor(undefined);
      setHasMore(false);
      setLimitReached(false);
      setLoadingMore(false);
    }
    setStatus('loading');
    setError(null);
    try {
      const page = await api.getFillPage(token);
      if (version !== requestVersion.current) return;
      setFills((current) => {
        const byId = new Map((loadedAccountKey.current === accountKey ? current : []).map((fill) => [fill.id, fill]));
        for (const fill of page.fills.filter((item) => !marketId || item.marketId === marketId)) byId.set(fill.id, fill);
        return [...byId.values()].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
      });
      setCursor(page.nextCursor);
      setHasMore(Boolean(page.nextCursor));
      setLimitReached(page.limitReached);
      setStatus('success');
    } catch {
      if (version !== requestVersion.current) return;
      setStatus('error');
      setError('Trade history could not be loaded from Polymarket.');
    }
  }, [token, marketId]);

  useEffect(() => {
    void loadFirstPage();
    return () => { requestVersion.current += 1; };
  }, [loadFirstPage]);

  useEffect(() => {
    const onFills = () => { void loadFirstPage(); };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void loadFirstPage();
    };
    window.addEventListener('perpsx:fills', onFills);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('perpsx:fills', onFills);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadFirstPage]);

  const loadMore = async () => {
    if (!token || !cursor || loadingMore) return;
    const version = requestVersion.current;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await api.getFillPage(token, cursor);
      if (version !== requestVersion.current) return;
      if (loadedAccountKey.current !== accountScopeKey(token)) return;
      const matching = page.fills.filter((fill) => !marketId || fill.marketId === marketId);
      setFills((current) => {
        const byId = new Map(current.map((fill) => [fill.id, fill]));
        for (const fill of matching) byId.set(fill.id, fill);
        return [...byId.values()].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
      });
      setCursor(page.nextCursor);
      setHasMore(Boolean(page.nextCursor));
      setLimitReached(page.limitReached);
    } catch {
      if (version === requestVersion.current) setError('More trade history could not be loaded. You can retry.');
    } finally {
      if (version === requestVersion.current) setLoadingMore(false);
    }
  };

  if (!token) return <div className="px-4 py-10 text-center"><ConnectPrompt /></div>;
  if (status === 'loading' && fills.length === 0) return <div className="px-4 py-8 text-center text-sm text-text-muted" role="status">Loading trade history from Polymarket…</div>;
  if (status === 'error' && fills.length === 0) return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <p className="text-sm text-red-300" role="alert">{error}</p>
      <Button variant="secondary" size="sm" onClick={() => void loadFirstPage()}><RefreshCw size={14} className="mr-2" />Retry</Button>
    </div>
  );

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
        <span className="text-xs text-text-dim">{fills.length} executions loaded{status === 'loading' && <span role="status"> · Refreshing</span>}</span>
        <Button variant="ghost" size="sm" onClick={() => void loadFirstPage()} aria-label="Refresh trade history"><RefreshCw size={14} /></Button>
      </div>
      {error && <p className="px-4 py-2 text-xs text-amber-300" role="alert">{error}</p>}
      {fills.length === 0 ? (
        <div>
          <EmptyState icon={Receipt} title={hasMore ? 'No fills on this page' : 'No fills found'} description={hasMore ? 'Earlier executions may be on the next Polymarket history page.' : limitReached ? 'Polymarket limited the available history for this account.' : 'Confirmed executions will appear here.'} />
        </div>
      ) : (
        <div className="max-h-[360px] overflow-auto">
          <div className="grid min-w-[740px] grid-cols-[0.8fr_1.4fr_0.8fr_0.7fr_1fr_0.7fr_1fr] gap-2 border-b border-border px-3 py-2 text-xs text-text-dim">
            <span>Side</span><span>Market</span><span className="text-right">Price</span><span className="text-right">Size</span><span className="text-right">Order</span><span className="text-right">Total fee</span><span className="text-right">Time</span>
          </div>
          {fills.map((fill) => {
            const market = markets.find((item) => item.id === fill.marketId);
            return <div key={fill.id} className="grid min-w-[740px] grid-cols-[0.8fr_1.4fr_0.8fr_0.7fr_1fr_0.7fr_1fr] items-center gap-2 border-b border-border/70 px-3 py-2 text-xs hover:bg-surface-2/40">
              <span className={clsx('font-medium', fill.side === 'buy' ? 'text-green' : 'text-red')}>
                {fill.side === 'buy' ? 'Buy' : 'Sell'}<span className="text-text-dim" title={fill.isMaker ? 'Maker' : 'Taker'}>{fill.isMaker ? ' · M' : ' · T'}</span>
              </span>
              <div className="flex min-w-0 items-center gap-2">
                <MarketIcon market={market} symbol={market ? undefined : `Instrument ${fill.marketId}`} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-white">{market?.symbol ?? `Instrument ${fill.marketId}`}</span>
                  {market?.name && <span className="block truncate text-text-dim">{market.name}</span>}
                </span>
              </div>
              <span className="text-right tabular-nums">{fmtPrice(fill.price, decimalsFor(fill.marketId) ?? priceDecimals)}</span>
              <span className="text-right tabular-nums text-text-muted">{fill.size.toFixed(4)}</span>
              <span className="truncate text-right tabular-nums text-text-dim" title={fill.orderId}>{fill.orderId || '—'}</span>
              <span className="text-right tabular-nums text-text-dim" title={`Polymarket: $${fill.fee.toFixed(4)} · PerpsX: $${(fill.builderFee ?? 0).toFixed(4)}`}>
                ${(fill.totalFee ?? fill.fee).toFixed(4)}
              </span>
              <span className="text-right tabular-nums text-text-dim">{formatTime(fill.timestamp)}</span>
            </div>;
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2">
        <span className="text-xs text-text-dim">Execution history is account-scoped and paginated by Polymarket.</span>
        <Button variant="ghost" size="sm" onClick={() => void loadMore()} disabled={!hasMore || loadingMore}>
          {loadingMore ? 'Loading…' : hasMore ? 'Load older fills' : limitReached ? 'History limit reached' : 'All available fills loaded'}
        </Button>
      </div>
    </div>
  );
}
