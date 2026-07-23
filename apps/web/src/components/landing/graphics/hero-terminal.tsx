'use client';

import { memo, useMemo } from 'react';
import clsx from 'clsx';
import type { Market, OrderBook, Candle } from '@polyperp/shared';
import { PriceSparkline } from './price-sparkline';

function fmtPrice(n: number) {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function OrderRow({
  price,
  size,
  width,
  side,
}: {
  price: string;
  size: string;
  width: number;
  side: 'bid' | 'ask';
}) {
  return (
    <div className="relative h-5 flex items-center justify-between px-2 text-[10px] tabular-nums">
      <div
        className={clsx(
          'absolute right-0 top-0 bottom-0 rounded-r transition-[width] duration-700 ease-out',
          side === 'bid' ? 'bg-green/15' : 'bg-red/15',
        )}
        style={{ width: `${width}%` }}
      />
      <span className={clsx('relative', side === 'bid' ? 'text-green' : 'text-red')}>{price}</span>
      <span className="relative text-text-dim">{size}</span>
    </div>
  );
}

export const HeroTerminal = memo(function HeroTerminal({
  market,
  orderbook,
  candles = [],
  className,
  compact = false,
}: {
  market: Market;
  orderbook?: OrderBook | null;
  candles?: Candle[];
  className?: string;
  /** Mobile: smaller chart, hide order book */
  compact?: boolean;
}) {
  const change24h = market.change24h ?? 0;
  const positive = change24h >= 0;

  const { asks, bids, maxSize } = useMemo(() => {
    const a = (orderbook?.asks ?? []).slice(0, 3).reverse();
    const b = (orderbook?.bids ?? []).slice(0, 3);
    const max = Math.max(...a.map((l) => l.size), ...b.map((l) => l.size), 1);
    return { asks: a, bids: b, maxSize: max };
  }, [orderbook]);

  return (
    <div className={clsx('relative w-full max-w-[560px] mx-auto lg:mx-0 lg:ml-auto', className)}>
      {!compact && (
        <div className="absolute -inset-8 rounded-[2rem] blur-3xl opacity-50 bg-brand/[0.08] pointer-events-none" />
      )}
      <div className={clsx(
        'relative glass gradient-border rounded-2xl overflow-hidden',
        !compact && 'shadow-[0_24px_80px_-24px_rgba(201,255,51,0.15),0_0_60px_-15px_rgba(255,255,255,0.1)] md:animate-tilt-hover',
      )}>
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/40 to-transparent pointer-events-none" />
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 bg-surface/90 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1" aria-hidden>
              <span className="w-2.5 h-2.5 rounded-full bg-red/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-green/80" />
            </div>
            <span className="text-xs text-text-dim font-mono">{market.symbol}</span>
          </div>
          <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-green">
            <span className="w-1.5 h-1.5 rounded-full bg-green" />
            Live
          </span>
        </div>
        <div className="absolute right-4 top-[4.5rem] text-[10px] text-text-dim tabular-nums pointer-events-none">
          Funding {(market.fundingRate * 100).toFixed(4)}%
        </div>

        <div className="relative px-4 pt-4 pb-3 bg-gradient-to-b from-surface/50 to-transparent">
          <div className="flex items-end justify-between mb-2">
            <div>
              <p className="text-xs text-text-dim uppercase tracking-wider">{market.name}</p>
              <p className="text-xl sm:text-2xl font-semibold tabular-nums tracking-tight transition-colors duration-300">
                {Number.isFinite(market.markPrice)
                  ? `$${fmtPrice(market.markPrice)}`
                  : '—'}
              </p>
            </div>
            <div className="text-right">
              <p className={clsx('text-sm font-medium tabular-nums', positive ? 'text-green' : 'text-red')}>
                {positive ? '+' : ''}
                {change24h.toFixed(2)}%
              </p>
              <p className="text-xs text-text-dim">24h</p>
            </div>
          </div>
          <PriceSparkline
            candles={candles}
            id={`hero-${market.id}`}
            height={compact ? 64 : 88}
            showGrid={!compact}
            className="opacity-90"
          />
        </div>

        {!compact && orderbook && (asks.length > 0 || bids.length > 0) && (
          <div className="px-4 pb-4 border-t border-border/60 pt-3 bg-surface/30">
            <p className="text-[9px] text-text-dim uppercase tracking-wider mb-2">Order book</p>
            <div className="space-y-0.5">
              {asks.map((level) => (
                <OrderRow
                  key={`a-${level.price}`}
                  price={fmtPrice(level.price)}
                  size={level.size.toFixed(3)}
                  width={(level.size / maxSize) * 100}
                  side="ask"
                />
              ))}
              <div className="h-px bg-border/80 my-1" />
              {bids.map((level) => (
                <OrderRow
                  key={`b-${level.price}`}
                  price={fmtPrice(level.price)}
                  size={level.size.toFixed(3)}
                  width={(level.size / maxSize) * 100}
                  side="bid"
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
