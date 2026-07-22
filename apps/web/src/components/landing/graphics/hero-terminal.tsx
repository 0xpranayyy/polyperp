'use client';

import clsx from 'clsx';
import type { Market, OrderBook, Candle } from '@polyperp/shared';
import { PriceSparkline } from './price-sparkline';

function fmtPrice(n: number) {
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
          'absolute right-0 top-0 bottom-0 rounded-r transition-all duration-500',
          side === 'bid' ? 'bg-green/15' : 'bg-red/15',
        )}
        style={{ width: `${width}%` }}
      />
      <span className={clsx('relative', side === 'bid' ? 'text-green' : 'text-red')}>{price}</span>
      <span className="relative text-text-dim">{size}</span>
    </div>
  );
}

export function HeroTerminal({
  market,
  orderbook,
  candles = [],
  className,
}: {
  market: Market;
  orderbook?: OrderBook | null;
  candles?: Candle[];
  className?: string;
}) {
  const positive = market.change24h >= 0;
  const asks = (orderbook?.asks ?? []).slice(0, 3).reverse();
  const bids = (orderbook?.bids ?? []).slice(0, 3);
  const maxSize = Math.max(...asks.map((l) => l.size), ...bids.map((l) => l.size), 1);

  return (
    <div className={clsx('relative w-full max-w-[540px] mx-auto lg:mx-0 lg:ml-auto', className)}>
      <div
        className={clsx(
          'absolute -inset-6 rounded-3xl blur-3xl opacity-50',
          positive ? 'bg-green/10' : 'bg-red/10',
        )}
      />
      <div className="relative glass gradient-border rounded-2xl overflow-hidden shadow-[0_0_60px_-15px_rgba(255,255,255,0.12)] animate-tilt-hover">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 bg-surface/90 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <span className="relative flex h-1.5 w-1.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green opacity-40" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-green" />
            </span>
            <span className="text-[10px] text-text-dim font-mono">{market.symbol}</span>
          </div>
          <span className="text-[10px] text-text-dim tabular-nums">
            Funding {(market.fundingRate * 100).toFixed(4)}%
          </span>
        </div>

        <div className="relative px-4 pt-4 pb-3 bg-gradient-to-b from-surface/50 to-transparent">
          <div className="flex items-end justify-between mb-2">
            <div>
              <p className="text-[10px] text-text-dim uppercase tracking-wider">{market.name}</p>
              <p className="text-2xl sm:text-3xl font-semibold tabular-nums tracking-tight">
                ${fmtPrice(market.markPrice)}
              </p>
            </div>
            <div className="text-right">
              <p className={clsx('text-sm font-medium tabular-nums', positive ? 'text-green' : 'text-red')}>
                {positive ? '+' : ''}
                {market.change24h.toFixed(2)}%
              </p>
              <p className="text-[10px] text-text-dim">24h</p>
            </div>
          </div>
          <PriceSparkline candles={candles} id={`hero-${market.id}`} height={88} showGrid className="opacity-90" />
        </div>

        {orderbook && (asks.length > 0 || bids.length > 0) && (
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
}
