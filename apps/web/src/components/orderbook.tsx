'use client';

import { useEffect, useMemo, useState } from 'react';
import type { OrderBook, Trade } from '@polyperp/shared';
import { groupingSteps, groupLevels } from '@/lib/trading-tools';
import { DepthChart } from '@/components/depth-chart';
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
  book: rawBook,
  onPriceClick,
  updatedAt,
  live,
  priceDecimals = 2,
  quantityDecimals = 4,
  tickSize = 0,
}: {
  book: OrderBook | null;
  onPriceClick?: (price: number, side: 'buy' | 'sell') => void;
  updatedAt?: number | null;
  live?: boolean;
  priceDecimals?: number;
  quantityDecimals?: number;
  tickSize?: number;
}) {
  const steps = useMemo(() => groupingSteps(tickSize), [tickSize]);
  const [step, setStep] = useState(0);
  const [view, setView] = useState<'book' | 'depth'>('book');
  useEffect(() => { setStep(0); }, [tickSize]);
  const groupStep = steps[step] ?? 0;
  // Grouped book: bids round down, asks round up (never a better price than real).
  const book = useMemo(() => (rawBook && groupStep > 0 && step > 0
    ? { ...rawBook, bids: groupLevels(rawBook.bids, groupStep, 'bid'), asks: groupLevels(rawBook.asks, groupStep, 'ask') }
    : rawBook), [rawBook, groupStep, step]);
  const stepDecimals = groupStep > 0 ? Math.max(0, Math.min(priceDecimals, (groupStep.toString().split('.')[1] ?? '').length)) : priceDecimals;
  const shownDecimals = step > 0 ? stepDecimals : priceDecimals;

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
    <div className="flex flex-col h-full text-xs font-data min-h-0">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5 font-sans shrink-0">
        <div role="tablist" aria-label="Order book view" className="flex gap-0.5 rounded-md border border-border bg-surface-2 p-0.5">
          {(['book', 'depth'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
              className={clsx('rounded px-2 py-0.5 text-micro font-medium capitalize transition-colors focus-ring', view === v ? 'bg-white text-black' : 'text-text-muted hover:text-white')}>
              {v}
            </button>
          ))}
        </div>
        {view === 'book' && steps.length > 1 && (
          <select aria-label="Group order book prices" value={step} onChange={(e) => setStep(Number(e.target.value))}
            className="rounded-md border border-border bg-surface-2 px-2 py-1 text-xs tabular-nums text-white focus-ring">
            {steps.map((s, i) => <option key={s} value={i}>{s.toFixed(Math.max(0, (s.toString().split('.')[1] ?? '').length))}</option>)}
          </select>
        )}
      </div>
      {view === 'depth' ? <DepthChart book={rawBook!} priceDecimals={priceDecimals} quantityDecimals={quantityDecimals} /> : (<>
      <div className="grid grid-cols-3 px-3 py-2 text-text-dim border-b border-border shrink-0">
        <span className="flex items-center gap-1.5">
          Price
          {live && <span className="text-nano text-green normal-case font-sans">live</span>}
          {stale && <span className="text-nano text-amber-400 normal-case font-sans">stale</span>}
        </span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Size</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Total</span>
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
            priceDecimals={shownDecimals}
            quantityDecimals={quantityDecimals}
            onClick={onPriceClick ? () => onPriceClick(level.price, 'buy') : undefined}
          />
        ))}
        <div className="py-2 px-3 text-center border-y border-border bg-surface-2 shrink-0">
          <p className="text-sm font-medium text-white tabular-nums">
            {mid != null ? `$${fmtPrice(mid, priceDecimals)}` : '—'}
          </p>
          <p className="text-micro text-text-dim mt-0.5 tabular-nums">
            Spread {spread != null ? `$${fmtPrice(spread, priceDecimals)}` : '—'}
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
            priceDecimals={shownDecimals}
            quantityDecimals={quantityDecimals}
            onClick={onPriceClick ? () => onPriceClick(level.price, 'sell') : undefined}
          />
        ))}
      </div>
      </>)}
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
  priceDecimals,
  quantityDecimals,
}: {
  price: number;
  size: number;
  total: number;
  side: 'bid' | 'ask';
  maxSize: number;
  onClick?: () => void;
  priceDecimals: number;
  quantityDecimals: number;
}) {
  const pct = (size / maxSize) * 100;
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={clsx(
        'terminal-book-row relative grid grid-cols-3 w-full px-3 py-1 text-left transition-colors',
        onClick ? 'cursor-pointer hover:bg-surface-2/80 focus-ring' : 'hover:bg-surface-2/50',
      )}
    >
      <div
        className={clsx('absolute inset-y-0 right-0', side === 'bid' ? 'bg-green/5' : 'bg-red/5')}
        style={{ width: `${pct}%` }}
      />
      <span className={clsx('relative tabular-nums', side === 'bid' ? 'text-green' : 'text-red')}>
        {fmtPrice(price, priceDecimals)}
      </span>
      <span className="relative border-l border-white/[0.045] pl-2 text-right tabular-nums text-text-muted">{size.toFixed(quantityDecimals)}</span>
      <span className="relative border-l border-white/[0.045] pl-2 text-right tabular-nums text-text-dim">{total.toFixed(quantityDecimals)}</span>
    </Tag>
  );
}

export function TradesPanel({
  trades,
  markPrice,
  priceDecimals = 2,
  quantityDecimals = 4,
}: {
  trades: Trade[];
  markPrice?: number;
  priceDecimals?: number;
  quantityDecimals?: number;
}) {
  if (trades.length === 0) {
    return <div className="flex flex-1 items-center justify-center p-4 text-sm text-text-muted">No trades</div>;
  }

  return (
    <div className="flex flex-col h-full text-xs font-data min-h-0">
      <div className="grid grid-cols-3 px-3 py-2 text-text-dim border-b border-border shrink-0">
        <span>Price</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Size</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Time</span>
      </div>
      <div className="flex-1 overflow-y-auto min-h-0">
        {trades.map((t, i) => {
          const prev = trades[i + 1];
          const ref = prev?.price ?? markPrice ?? t.price;
          const buy = t.price >= ref;
          return (
            <div key={t.id} className="grid grid-cols-3 px-3 py-1 hover:bg-surface-2/50">
              <span className={clsx('tabular-nums', buy ? 'text-green' : 'text-red')}>
                {fmtPrice(t.price, priceDecimals)}
              </span>
              <span className="border-l border-white/[0.045] pl-2 text-right tabular-nums text-text-muted">{t.size.toFixed(quantityDecimals)}</span>
              <span className="border-l border-white/[0.045] pl-2 text-right tabular-nums text-text-dim">
                {new Date(t.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
