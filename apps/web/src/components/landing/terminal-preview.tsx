'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ArrowUpRight } from 'lucide-react';
import type { Candle, Market, OrderBook } from '@polyperp/shared';
import { calcLiquidationPrice } from '@polyperp/shared';
import { fmtFundingRate, fmtPrice, fmtUsd, openInterestNotional } from '@/lib/format-market';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { CandleChart } from './candle-chart';

/** Margin used for the order preview. It is an example input, labelled as such. */
export const PREVIEW_MARGIN = 1_000;

export function previewLeverage(m: Market) {
  return Math.max(1, Math.min(10, m.maxLeverage || 1));
}

/** Flash the price green or red when it ticks; keyed so each tick restarts. */
function useTick(price: number) {
  const prev = useRef(price);
  const [tick, setTick] = useState<{ dir: 'up' | 'down'; n: number } | null>(null);
  useEffect(() => {
    if (price !== prev.current && prev.current > 0 && price > 0) {
      setTick((t) => ({ dir: price > prev.current ? 'up' : 'down', n: (t?.n ?? 0) + 1 }));
    }
    prev.current = price;
  }, [price]);
  return tick;
}

const short = (m: Market) => (m.displaySymbol ?? m.symbol).replace(/-USD$/, '');

function BookSide({ levels, side, max, dp }: { levels: { price: number; size: number }[]; side: 'bid' | 'ask'; max: number; dp: number }) {
  return (
    <>
      {levels.map((l) => (
        <div key={`${side}${l.price}`} className="relative grid h-[22px] grid-cols-2 items-center px-3 font-data text-[11.5px] tabular-nums">
          <span aria-hidden className={clsx('absolute inset-y-px right-0', side === 'bid' ? 'bg-green/[0.11]' : 'bg-red/[0.11]')}
            style={{ width: `${Math.max(3, (l.size / max) * 100)}%` }} />
          <span className={clsx('relative', side === 'bid' ? 'text-green' : 'text-red')}>{fmtPrice(l.price, dp)}</span>
          <span className="relative text-right text-white/60">{l.size.toLocaleString(undefined, { maximumFractionDigits: 3 })}</span>
        </div>
      ))}
    </>
  );
}

/**
 * The landing hero image: a working view of The Terminal built from live
 * venue data (mark, candles, order book, funding). The order preview uses a
 * labelled example amount; its liquidation price comes from the market's own
 * maintenance margin. Nothing here is a mock-up figure.
 */
export const TerminalPreview = memo(function TerminalPreview({
  markets,
  active,
  onSelect,
  orderbook,
  candles,
  compact,
}: {
  markets: Market[];
  active: Market;
  onSelect: (m: Market) => void;
  orderbook: OrderBook | null;
  candles: Candle[];
  compact: boolean;
}) {
  const dp = active.priceDecimals ?? 2;
  const tick = useTick(active.markPrice);
  const [hovered, setHovered] = useState<Candle | null>(null);
  useEffect(() => { setHovered(null); }, [active.id]);
  const hasChange = active.openPrice24h != null;
  const up = active.change24h >= 0;
  const href = `/trade/${active.id}`;

  const book = useMemo(() => {
    const b = orderbook && orderbook.marketId === active.id ? orderbook : null;
    const asks = (b?.asks ?? []).slice(0, 7).reverse();
    const bids = (b?.bids ?? []).slice(0, 7);
    const max = Math.max(1, ...asks.map((l) => l.size), ...bids.map((l) => l.size));
    const bestAsk = b?.asks?.[0]?.price;
    const bestBid = b?.bids?.[0]?.price;
    return { asks, bids, max, spread: bestAsk && bestBid ? bestAsk - bestBid : null };
  }, [orderbook, active.id]);

  const lev = previewLeverage(active);
  const notional = PREVIEW_MARGIN * lev;
  const mark = active.markPrice;
  const size = mark > 0 ? notional / mark : 0;
  const liq = mark > 0 ? calcLiquidationPrice('long', mark, lev, active.maintenanceMarginPct) : 0;
  const oi = openInterestNotional(active.openInterest, mark);

  const stats = [
    { label: 'Index', value: active.indexPrice > 0 ? `$${fmtPrice(active.indexPrice, dp)}` : '—' },
    { label: `Funding / ${active.fundingIntervalHours ?? 1}h`, value: fmtFundingRate(active.fundingRate),
      tone: active.fundingRate > 0 ? 'text-red' : active.fundingRate < 0 ? 'text-green' : '' },
    { label: 'Open interest', value: oi > 0 ? fmtUsd(oi) : '—' },
    { label: '24h volume', value: active.volume24h > 0 ? fmtUsd(active.volume24h) : '—' },
  ];

  return (
    <div className="overflow-hidden rounded-[18px] border border-white/[0.09] bg-[#0b0b0b] shadow-[0_1px_0_rgba(255,255,255,0.05)_inset,0_50px_100px_-40px_rgba(0,0,0,0.9)]">
      {/* Market tabs */}
      <div className="flex items-center gap-3 border-b border-white/[0.07] px-2 py-2 sm:px-3">
        <div role="tablist" aria-label="Preview market" className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto scrollbar-none">
          {markets.map((m) => {
            const on = m.id === active.id;
            const known = m.openPrice24h != null;
            return (
              <button key={m.id} type="button" role="tab" aria-selected={on} onClick={() => onSelect(m)}
                className={clsx('flex shrink-0 items-baseline gap-2 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors focus-ring md:py-1.5',
                  on ? 'bg-white/[0.08] text-white' : 'text-white/50 hover:bg-white/[0.03] hover:text-white')}>
                {short(m)}
                <span className={clsx('hidden font-data text-[11.5px] font-normal tabular-nums sm:inline',
                  !known ? 'text-white/55' : m.change24h >= 0 ? 'text-green/90' : 'text-red/90')}>
                  {known ? `${m.change24h >= 0 ? '+' : ''}${m.change24h.toFixed(2)}%` : '—'}
                </span>
              </button>
            );
          })}
        </div>
        <FeedStatusPill className="hidden shrink-0 sm:inline-flex" />
      </div>

      <div className={clsx('grid', !compact && 'lg:grid-cols-[minmax(0,1fr)_224px_264px]')}>
        {/* Price + chart */}
        <div className="min-w-0 lg:border-r lg:border-white/[0.07]">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 pt-4 sm:px-5">
            <div className="min-w-0">
              <p className="text-[13px] text-white/50">{active.symbol} <span className="text-white/55">· {active.name}</span></p>
              <p className="mt-1 flex items-baseline gap-2.5">
                <span key={tick?.n ?? 0} className={clsx('font-data text-[28px] font-semibold leading-none tracking-tight tabular-nums sm:text-[32px]',
                  tick?.dir === 'up' && 'price-flash-up', tick?.dir === 'down' && 'price-flash-down')}>${fmtPrice(mark, dp)}</span>
                <span className={clsx('font-data text-sm font-medium tabular-nums', !hasChange ? 'text-white/55' : up ? 'text-green' : 'text-red')}>
                  {hasChange ? `${up ? '+' : ''}${active.change24h.toFixed(2)}%` : '—'}
                </span>
              </p>
            </div>
            {!compact && (
              <dl className="hidden gap-6 sm:flex">
                {(hovered ? [
                  { label: new Date(hovered.time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), value: '', tone: 'text-white/50' },
                  { label: 'Open', value: `$${fmtPrice(hovered.open, dp)}`, tone: '' },
                  { label: 'High', value: `$${fmtPrice(hovered.high, dp)}`, tone: '' },
                  { label: 'Low', value: `$${fmtPrice(hovered.low, dp)}`, tone: '' },
                  { label: 'Close', value: `$${fmtPrice(hovered.close, dp)}`, tone: hovered.close >= hovered.open ? 'text-green' : 'text-red' },
                ] : stats).map((s) => (
                  <div key={s.label}>
                    <dt className="text-[11px] text-white/55">{s.label}</dt>
                    <dd className={clsx('mt-0.5 font-data text-[13px] tabular-nums text-white/85', s.tone)}>{s.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <CandleChart candles={candles} height={compact ? 200 : 330} priceDecimals={dp} maxCandles={compact ? 44 : 72}
            className="mt-3 px-2 pb-3 sm:px-3" onHover={compact ? undefined : setHovered} />
        </div>

        {/* Order book */}
        {!compact && (
          <div className="hidden flex-col border-white/[0.07] py-3 lg:flex">
            <p className="mb-1 grid grid-cols-2 px-3 text-[11px] text-white/55"><span>Price</span><span className="text-right">Size</span></p>
            {book.asks.length + book.bids.length === 0 ? (
              <div className="space-y-1.5 px-3 pt-2" aria-hidden>
                {Array.from({ length: 12 }).map((_, i) => <div key={i} className="h-4 animate-pulse rounded bg-white/[0.03]" />)}
              </div>
            ) : (
              <>
                <BookSide levels={book.asks} side="ask" max={book.max} dp={dp} />
                <p className="my-1 flex justify-between border-y border-white/[0.06] px-3 py-1.5 font-data text-[11.5px] tabular-nums">
                  <span className="text-white/85">${fmtPrice(mark, dp)}</span>
                  <span className="text-white/55">{book.spread != null ? `Spread ${fmtPrice(book.spread, dp)}` : 'Spread —'}</span>
                </p>
                <BookSide levels={book.bids} side="bid" max={book.max} dp={dp} />
              </>
            )}
          </div>
        )}

        {/* Order preview */}
        {!compact && (
          <div className="hidden flex-col border-t border-white/[0.07] p-4 lg:flex lg:border-l lg:border-t-0">
            <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-white/[0.04] p-1">
              <span className="rounded-[7px] bg-green py-1.5 text-center text-[13px] font-semibold text-black">Long</span>
              <span className="py-1.5 text-center text-[13px] font-medium text-white/55">Short</span>
            </div>
            <p className="mt-4 text-[11px] text-white/55">Margin (example)</p>
            <p className="mt-1 rounded-[10px] border border-white/[0.09] px-3 py-2 font-data text-[15px] tabular-nums">
              {PREVIEW_MARGIN.toLocaleString()} <span className="text-white/55">pUSD</span>
            </p>
            <div className="mt-4 flex items-center justify-between text-[11px] text-white/55">
              <span>Leverage</span><span className="font-data text-[13px] text-white tabular-nums">{lev}×</span>
            </div>
            <div className="relative mt-2 h-1 rounded-full bg-white/[0.1]">
              <span className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${(lev / Math.max(lev, active.maxLeverage || lev)) * 100}%` }} />
            </div>
            <dl className="mt-5 space-y-2 text-[12.5px]">
              {[
                ['Notional', `$${notional.toLocaleString()}`],
                ['Size', size > 0 ? `${size.toLocaleString(undefined, { maximumFractionDigits: active.quantityDecimals ?? 4 })} ${short(active)}` : '—'],
                ['Liquidation price', liq > 0 ? `$${fmtPrice(liq, dp)}` : '—'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-white/55">{k}</dt>
                  <dd className="font-data tabular-nums text-white/90">{v}</dd>
                </div>
              ))}
            </dl>
            <Link href={href} className="mt-auto flex h-10 items-center justify-center gap-1.5 rounded-[10px] bg-white text-[13px] font-semibold text-black transition-colors hover:bg-white/90 focus-ring">
              Open {short(active)} in the Terminal<ArrowUpRight aria-hidden="true" size={14} />
            </Link>
          </div>
        )}
      </div>

      {compact && (
        <div className="grid grid-cols-2 gap-2 border-t border-white/[0.07] p-3">
          <Link href={href} className="flex h-11 items-center justify-center rounded-[10px] bg-green text-[15px] font-semibold text-black focus-ring">Long</Link>
          <Link href={href} className="flex h-11 items-center justify-center rounded-[10px] bg-red text-[15px] font-semibold text-black focus-ring">Short</Link>
        </div>
      )}
    </div>
  );
});
