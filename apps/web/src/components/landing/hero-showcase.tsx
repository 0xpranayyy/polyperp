'use client';

import { memo, useMemo } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ArrowUpRight } from 'lucide-react';
import type { Candle, Market, OrderBook } from '@polyperp/shared';
import { PriceSparkline } from './graphics/price-sparkline';

function fmt(n: number, decimals = 2) {
  if (!Number.isFinite(n) || n <= 0) return '—';
  const d = Math.min(Math.max(decimals, 2), 8);
  return n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
}

function BookRow({ price, size, width, side }: { price: string; size: string; width: number; side: 'bid' | 'ask' }) {
  return (
    <div className="relative flex h-[22px] items-center justify-between px-2.5 font-data text-[11px] tabular-nums">
      <span aria-hidden className={clsx('absolute inset-y-0.5 right-0 rounded-l-sm transition-[width] duration-700', side === 'bid' ? 'bg-green/[0.13]' : 'bg-red/[0.13]')}
        style={{ width: `${Math.max(4, width)}%` }} />
      <span className={clsx('relative', side === 'bid' ? 'text-green' : 'text-red')}>{price}</span>
      <span className="relative text-text-dim">{size}</span>
    </div>
  );
}

/**
 * Live preview of The Terminal for the landing hero: market chips, live mark
 * price with a recent-price line, the top of the real order book, and an
 * order-ticket preview that links into the app. Everything shown is live data
 * for the selected market; missing values render as "—".
 */
export const HeroShowcase = memo(function HeroShowcase({
  markets,
  active,
  onSelect,
  orderbook,
  candles,
  compact = false,
}: {
  markets: Market[];
  active: Market;
  onSelect: (m: Market) => void;
  orderbook: OrderBook | null;
  candles: Candle[];
  compact?: boolean;
}) {
  const hasChange = active.openPrice24h != null;
  const up = active.change24h >= 0;

  const { asks, bids, maxSize, spread } = useMemo(() => {
    const book = orderbook && orderbook.marketId === active.id ? orderbook : null;
    const a = (book?.asks ?? []).slice(0, 4).reverse();
    const b = (book?.bids ?? []).slice(0, 4);
    const max = Math.max(...a.map((l) => l.size), ...b.map((l) => l.size), 1);
    const bestAsk = book?.asks?.[0]?.price;
    const bestBid = book?.bids?.[0]?.price;
    return { asks: a, bids: b, maxSize: max, spread: bestAsk && bestBid ? bestAsk - bestBid : null };
  }, [orderbook, active.id]);

  return (
    <div className="relative">
      <div className="terminal-panel relative overflow-hidden shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.02)]">
        <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/50 to-transparent" />

        {/* Window bar + market chips */}
        <div className="flex items-center gap-3 border-b border-border px-3 py-2.5">
          <div aria-hidden className="hidden items-center gap-1.5 sm:flex">
            <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
          </div>
          <div role="tablist" aria-label="Preview market" className="flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-none">
            {markets.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={m.id === active.id}
                onClick={() => onSelect(m)}
                className={clsx(
                  'shrink-0 rounded-[calc(var(--radius-control)-4px)] px-2.5 py-1 text-xs font-medium transition-colors focus-ring',
                  m.id === active.id ? 'bg-white/[0.08] text-white' : 'text-text-dim hover:text-white',
                )}
              >
                {(m.displaySymbol ?? m.symbol).replace(/-USD$/, '')}
              </button>
            ))}
          </div>
        </div>

        <div className={clsx('grid', !compact && 'sm:grid-cols-[1fr_190px]')}>
          {/* Price + chart */}
          <div className="p-4 sm:border-r sm:border-border">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-[11px] uppercase tracking-[0.12em] text-text-dim">{active.symbol} · Mark</p>
                <p className="mt-1 font-data text-2xl sm:text-[1.75rem] font-semibold tracking-tight tabular-nums">${fmt(active.markPrice, active.priceDecimals)}</p>
              </div>
              <span className={clsx('mb-1 rounded-full px-2 py-0.5 font-data text-xs font-semibold tabular-nums',
                !hasChange ? 'bg-white/[0.05] text-text-dim' : up ? 'bg-green/10 text-green' : 'bg-red/10 text-red')}>
                {hasChange ? `${up ? '+' : ''}${active.change24h.toFixed(2)}%` : '—'}
              </span>
            </div>
            <PriceSparkline candles={candles} id={`hero-${active.id}`} height={compact ? 70 : 120} showGrid={!compact} className="mt-3" />
            <dl className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
              <div><dt className="text-text-dim">Index</dt><dd className="font-data tabular-nums text-white/80">{active.indexPrice > 0 ? `$${fmt(active.indexPrice, active.priceDecimals)}` : '—'}</dd></div>
              <div><dt className="text-text-dim">Funding</dt><dd className={clsx('font-data tabular-nums', active.fundingRate > 0 ? 'text-red' : active.fundingRate < 0 ? 'text-green' : 'text-white/80')}>{(active.fundingRate * 100).toFixed(4)}%</dd></div>
              <div><dt className="text-text-dim">Max lev.</dt><dd className="font-data tabular-nums text-white/80">{active.maxLeverage}×</dd></div>
            </dl>
          </div>

          {/* Order book */}
          {!compact && (
            <div className="hidden flex-col border-t border-border py-3 sm:flex sm:border-t-0">
              <p className="mb-1.5 flex justify-between px-2.5 text-[10px] uppercase tracking-[0.12em] text-text-dim"><span>Price</span><span>Size</span></p>
              {asks.length + bids.length === 0 ? (
                <p className="px-2.5 py-6 text-center text-[11px] text-text-dim">Order book loading…</p>
              ) : (
                <>
                  {asks.map((l) => <BookRow key={`a${l.price}`} side="ask" price={fmt(l.price, active.priceDecimals)} size={l.size.toLocaleString(undefined, { maximumFractionDigits: 3 })} width={(l.size / maxSize) * 100} />)}
                  <p className="my-1 border-y border-border/70 px-2.5 py-1 text-center text-[10px] text-text-dim tabular-nums">
                    {spread != null ? `Spread ${fmt(spread, active.priceDecimals)}` : 'Spread —'}
                  </p>
                  {bids.map((l) => <BookRow key={`b${l.price}`} side="bid" price={fmt(l.price, active.priceDecimals)} size={l.size.toLocaleString(undefined, { maximumFractionDigits: 3 })} width={(l.size / maxSize) * 100} />)}
                </>
              )}
            </div>
          )}
        </div>

        {/* Order ticket preview */}
        <div className="border-t border-border bg-white/[0.012] p-3">
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <Link href={`/trade/${active.id}`} className="flex h-9 items-center justify-center rounded-[calc(var(--radius-control)-4px)] bg-green/15 text-sm font-semibold text-green shadow-[inset_0_0_0_1px_rgba(0,230,118,0.35)] transition-colors hover:bg-green/20 focus-ring">
              Long
            </Link>
            <Link href={`/trade/${active.id}`} className="flex h-9 items-center justify-center rounded-[calc(var(--radius-control)-4px)] bg-red/10 text-sm font-semibold text-red shadow-[inset_0_0_0_1px_rgba(255,82,82,0.3)] transition-colors hover:bg-red/15 focus-ring">
              Short
            </Link>
            <Link href={`/trade/${active.id}`} aria-label={`Open ${active.symbol} in The Terminal`}
              className="flex h-9 items-center gap-1 rounded-[calc(var(--radius-control)-4px)] border border-white/[0.1] px-3 text-xs font-medium text-white/80 transition-colors hover:bg-white/[0.06] hover:text-white focus-ring">
              Terminal<ArrowUpRight aria-hidden="true" size={13} />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
});
