'use client';

import type { OrderBook, Trade } from '@polyperp/shared';
import clsx from 'clsx';

export function OrderBookPanel({ book }: { book: OrderBook | null }) {
  if (!book) return <div className="p-4 text-sm text-text-muted">Loading...</div>;

  const maxSize = Math.max(
    ...book.bids.map((b) => b.size),
    ...book.asks.map((a) => a.size),
    1,
  );

  return (
    <div className="flex flex-col h-full text-xs font-mono">
      <div className="grid grid-cols-3 px-3 py-2 text-text-dim border-b border-border">
        <span>Price</span>
        <span className="text-right">Size</span>
        <span className="text-right">Total</span>
      </div>
      <div className="flex-1 overflow-y-auto">
        {[...book.asks].reverse().map((level, i) => (
          <BookRow key={`a-${i}`} price={level.price} size={level.size} side="ask" maxSize={maxSize} />
        ))}
        <div className="py-2 text-center text-sm font-medium text-white border-y border-border bg-surface-2">
          Spread
        </div>
        {book.bids.map((level, i) => (
          <BookRow key={`b-${i}`} price={level.price} size={level.size} side="bid" maxSize={maxSize} />
        ))}
      </div>
    </div>
  );
}

function BookRow({
  price,
  size,
  side,
  maxSize,
}: {
  price: number;
  size: number;
  side: 'bid' | 'ask';
  maxSize: number;
}) {
  const pct = (size / maxSize) * 100;
  return (
    <div className="relative grid grid-cols-3 px-3 py-1 hover:bg-surface-2/50">
      <div
        className={clsx('absolute inset-y-0', side === 'bid' ? 'right-0 bg-green/5' : 'right-0 bg-red/5')}
        style={{ width: `${pct}%` }}
      />
      <span className={clsx('relative tabular-nums', side === 'bid' ? 'text-green' : 'text-red')}>
        {price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </span>
      <span className="relative text-right tabular-nums text-text-muted">{size.toFixed(4)}</span>
      <span className="relative text-right tabular-nums text-text-dim">{(price * size).toFixed(0)}</span>
    </div>
  );
}

export function TradesPanel({ trades }: { trades: Trade[] }) {
  return (
    <div className="flex flex-col h-full text-xs font-mono">
      <div className="grid grid-cols-3 px-3 py-2 text-text-dim border-b border-border">
        <span>Price</span>
        <span className="text-right">Size</span>
        <span className="text-right">Time</span>
      </div>
      <div className="flex-1 overflow-y-auto">
        {trades.map((t) => (
          <div key={t.id} className="grid grid-cols-3 px-3 py-1 hover:bg-surface-2/50">
            <span className="text-white tabular-nums">{t.price.toFixed(2)}</span>
            <span className="text-right tabular-nums text-text-muted">{t.size.toFixed(4)}</span>
            <span className="text-right tabular-nums text-text-dim">
              {new Date(t.timestamp).toLocaleTimeString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
