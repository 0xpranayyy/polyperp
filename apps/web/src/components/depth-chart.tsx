'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { OrderBook } from '@polyperp/shared';
import { depthCurve } from '@/lib/indicators';
import { fmtPrice } from '@/lib/format-market';

/**
 * Cumulative depth around the mid: bids step down to the left in green, asks
 * step up to the right in red. Hover shows the size available up to a price.
 * Uses the ungrouped book.
 */
export function DepthChart({ book, priceDecimals, quantityDecimals }: { book: OrderBook; priceDecimals: number; quantityDecimals: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 300, h: 260 });
  const [hoverX, setHoverX] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(160, Math.round(e.contentRect.width)), h: Math.max(140, Math.round(e.contentRect.height)) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bids = useMemo(() => depthCurve(book.bids, 'bid'), [book.bids]);
  const asks = useMemo(() => depthCurve(book.asks, 'ask'), [book.asks]);
  if (bids.length === 0 || asks.length === 0) {
    return <p className="flex flex-1 items-center justify-center p-4 text-center text-xs text-text-muted">Depth needs both bids and asks.</p>;
  }

  const { w, h } = size;
  const PADB = 18;
  const mid = (bids[0].price + asks[0].price) / 2;
  // Symmetric price window so both sides are comparable.
  const half = Math.max(mid - bids[bids.length - 1].price, asks[asks.length - 1].price - mid);
  const lo = mid - half;
  const hi = mid + half;
  const maxTotal = Math.max(bids[bids.length - 1].total, asks[asks.length - 1].total);
  const x = (p: number) => ((p - lo) / (hi - lo)) * w;
  const y = (t: number) => (h - PADB) - (t / maxTotal) * (h - PADB - 8);

  const step = (pts: { price: number; total: number }[], side: 'bid' | 'ask') => {
    let d = `M${x(pts[0].price)},${h - PADB}`;
    let prevY = h - PADB;
    for (const p of pts) { d += ` L${x(p.price)},${prevY} L${x(p.price)},${y(p.total)}`; prevY = y(p.total); }
    const edge = side === 'bid' ? 0 : w;
    return { line: `${d} L${edge},${prevY}`, area: `${d} L${edge},${prevY} L${edge},${h - PADB} Z` };
  };
  const b = step(bids, 'bid');
  const a = step(asks, 'ask');

  let hover: { price: number; total: number; side: 'bid' | 'ask' } | null = null;
  if (hoverX != null) {
    const price = lo + (hoverX / w) * (hi - lo);
    if (price <= bids[0].price) {
      const lvl = [...bids].reverse().find((p) => p.price >= price) ?? bids[0];
      hover = { price, total: price < bids[bids.length - 1].price ? bids[bids.length - 1].total : lvl.total, side: 'bid' };
    } else if (price >= asks[0].price) {
      const lvl = [...asks].reverse().find((p) => p.price <= price) ?? asks[0];
      hover = { price, total: lvl.total, side: 'ask' };
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-[30px] items-center justify-between gap-2 px-3 py-1.5 font-data text-micro tabular-nums">
        {hover ? (
          <>
            <span className="text-text-muted">${fmtPrice(hover.price, priceDecimals)}</span>
            <span className={hover.side === 'bid' ? 'text-green' : 'text-red'}>{hover.total.toFixed(quantityDecimals)} {hover.side === 'bid' ? 'bid' : 'offered'}</span>
          </>
        ) : (
          <span className="text-text-dim">Mid ${fmtPrice(mid, priceDecimals)} · ±{((half / mid) * 100).toFixed(2)}%</span>
        )}
      </div>
      <div ref={wrap} className="relative min-h-0 flex-1">
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 block" role="img"
          aria-label={`Market depth: ${bids[bids.length - 1].total.toFixed(quantityDecimals)} bid and ${asks[asks.length - 1].total.toFixed(quantityDecimals)} offered within ${((half / mid) * 100).toFixed(2)}% of mid`}
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHoverX(e.clientX - r.left); }}
          onPointerLeave={() => setHoverX(null)}>
          <path d={b.area} fill="var(--color-green)" fillOpacity="0.12" />
          <path d={b.line} fill="none" stroke="var(--color-green)" strokeWidth="1.25" />
          <path d={a.area} fill="var(--color-red)" fillOpacity="0.12" />
          <path d={a.line} fill="none" stroke="var(--color-red)" strokeWidth="1.25" />
          <line x1={x(mid)} x2={x(mid)} y1={0} y2={h - PADB} stroke="white" strokeOpacity="0.15" strokeDasharray="2 3" />
          {hoverX != null && <line x1={hoverX} x2={hoverX} y1={0} y2={h - PADB} stroke="white" strokeOpacity="0.3" />}
          <text x={4} y={h - 5} className="fill-[var(--color-text-dim)] font-data" fontSize="10">{fmtPrice(lo, priceDecimals)}</text>
          <text x={w - 4} y={h - 5} textAnchor="end" className="fill-[var(--color-text-dim)] font-data" fontSize="10">{fmtPrice(hi, priceDecimals)}</text>
        </svg>
      </div>
    </div>
  );
}
