'use client';

import type { OrderBook, Trade } from '@polyperp/shared';
import clsx from 'clsx';
import { fmtPrice } from '@/lib/format-market';
import { EmptyState } from '@/components/ui';

function bookMid(book: OrderBook) {
  const bestBid = book.bids[0]?.price;
  const bestAsk = book.asks[0]?.price;
  if (bestBid == null || bestAsk == null) return null;
  return (bestBid + bestAsk) / 2;
}

function bookSpread(book: OrderBook) {
  const bestBid = book.bids[0]?.price;
  const bestAsk = book.asks[0]?.price;
  if (bestBid == null || bestAsk == null) return null;
  return bestAsk - bestBid;
}

export function OrderBookPanel({
  book,
  onPriceClick,
  updatedAt,
  live,
}: {
  book: OrderBook | null;
  onPriceClick?: (price: number, side: 'buy' | 'sell') => void;
  updatedAt?: number | null;
  live?: boolean;
}) {
  if (!book) {
    return <div className="flex flex-1 items-center justify-center p-4 text-sm text-text-muted">Loading…</div>;
  }

  if (book.bids.length === 0 && book.asks.length === 0) {
    return <EmptyState title="No liquidity yet" description="This market has no resting orders right now." />;
  }

  const maxSize = Math.max(
    ...book.bids.map((b) => b.size),
    ...book.asks.map((a) => a.size),
    1,
  );
  const mid = bookMid(book);
  const spread = bookSpread(book);
  const spreadPct = mid && spread != null ? (spread / mid) * 100 : null;

  const asks = [...book.asks].reverse();
  let askTotal = 0;
  const askRows = asks.map((level) => {
    askTotal += level.size;
    return { ...level, total: askTotal };
  });

  let bidTotal = 0;
  const bidRows = book.bids.map((level) => {
    bidTotal += level.size;
    return { ...level, total: bidTotal };
  });

  const stale = !live && updatedAt != null && Date.now() - updatedAt > 8000;

  return (
    <div className="flex flex-col h-full text-xs font-mono min-h-0">
      <div className="grid grid-cols-3 px-3 py-2 text-text-dim border-b border-border shrink-0">
        <span className="flex items-center gap-1.5">
          Price
          {live && <span className="text-nano text-green normal-case font-sans">live</span>}
          {stale && <span className="text-nano text-amber-400 normal-case font-sans">stale</span>}
        </span>
        <span className="text-right">Size</span>
        <span className="text-right">Total</span>
      </div>
      <div className="flex-1 overflow-y-auto min-h-0">
        {askRows.map((level) => (
          <BookRow
            key={`ask-${level.price}`}
            price={level.price}
            size={level.size}
            total={level.total}
            side="ask"
            maxSize={maxSize}
            onClick={onPriceClick ? () => onPriceClick(level.price, 'buy') : undefined}
          />
        ))}
        <div className="py-2 px-3 text-center border-y border-border bg-surface-2 shrink-0">
          <p className="text-sm font-medium text-white tabular-nums">
            {mid != null ? `$${fmtPrice(mid)}` : '—'}
          </p>
          <p className="text-micro text-text-dim mt-0.5 tabular-nums">
            Spread {spread != null ? `$${fmtPrice(spread)}` : '—'}
            {spreadPct != null ? ` · ${spreadPct.toFixed(3)}%` : ''}
          </p>
          {onPriceClick && mid != null && (
            <div className="flex gap-1.5 mt-2 justify-center">
              <button
                type="button"
                onClick={() => onPriceClick(mid, 'buy')}
                className="px-2 py-0.5 rounded-md text-micro bg-green/10 text-green border border-green/20 hover:bg-green/20 transition-colors"
              >
                Buy mid
              </button>
              <button
                type="button"
                onClick={() => onPriceClick(mid, 'sell')}
                className="px-2 py-0.5 rounded-md text-micro bg-red/10 text-red border border-red/20 hover:bg-red/20 transition-colors"
              >
                Sell mid
              </button>
            </div>
          )}
        </div>
        {bidRows.map((level) => (
          <BookRow
            key={`bid-${level.price}`}
            price={level.price}
            size={level.size}
            total={level.total}
            side="bid"
            maxSize={maxSize}
            onClick={onPriceClick ? () => onPriceClick(level.price, 'sell') : undefined}
          />
        ))}
      </div>
    </div>
  );
}

function BookRow({
  price,
  size,
  total,
  side,
  maxSize,
  onClick,
}: {
  price: number;
  size: number;
  total: number;
  side: 'bid' | 'ask';
  maxSize: number;
  onClick?: () => void;
}) {
  const pct = (size / maxSize) * 100;
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={clsx(
        'relative grid grid-cols-3 w-full px-3 py-1 text-left transition-colors',
        onClick ? 'cursor-pointer hover:bg-surface-2/80 focus-ring' : 'hover:bg-surface-2/50',
      )}
    >
      <div
        className={clsx('absolute inset-y-0 right-0', side === 'bid' ? 'bg-green/5' : 'bg-red/5')}
        style={{ width: `${pct}%` }}
      />
      <span className={clsx('relative tabular-nums', side === 'bid' ? 'text-green' : 'text-red')}>
        {fmtPrice(price)}
      </span>
      <span className="relative text-right tabular-nums text-text-muted">{size.toFixed(4)}</span>
      <span className="relative text-right tabular-nums text-text-dim">{total.toFixed(4)}</span>
    </Tag>
  );
}

export function TradesPanel({
  trades,
  markPrice,
}: {
  trades: Trade[];
  markPrice?: number;
}) {
  if (trades.length === 0) {
    return <div className="flex flex-1 items-center justify-center p-4 text-sm text-text-muted">No trades</div>;
  }

  return (
    <div className="flex flex-col h-full text-xs font-mono min-h-0">
      <div className="grid grid-cols-3 px-3 py-2 text-text-dim border-b border-border shrink-0">
        <span>Price</span>
        <span className="text-right">Size</span>
        <span className="text-right">Time</span>
      </div>
      <div className="flex-1 overflow-y-auto min-h-0">
        {trades.map((t, i) => {
          const prev = trades[i + 1];
          const ref = prev?.price ?? markPrice ?? t.price;
          const buy = t.price >= ref;
          return (
            <div key={t.id} className="grid grid-cols-3 px-3 py-1 hover:bg-surface-2/50">
              <span className={clsx('tabular-nums', buy ? 'text-green' : 'text-red')}>
                {fmtPrice(t.price)}
              </span>
              <span className="text-right tabular-nums text-text-muted">{t.size.toFixed(4)}</span>
              <span className="text-right tabular-nums text-text-dim">
                {new Date(t.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
