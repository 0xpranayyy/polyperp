'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Market } from '@polyperp/shared';
import { api } from '@/lib/api';
import { summarizeFundingRates, type FundingPoint } from '@/lib/funding-stats';
import { Skeleton } from '@/components/ui';

const DAYS = 7;
const pct = (v: number, d = 4) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(d)}%`;

/** Seven days of funding rates for one market, with summary figures. */
export function FundingHistory({ market }: { market: Market }) {
  const [points, setPoints] = useState<FundingPoint[] | null>(null);
  const [error, setError] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(260);

  useEffect(() => {
    let cancelled = false;
    setPoints(null);
    setError(false);
    api.getFundingHistory(market.id, DAYS)
      .then((p) => { if (!cancelled) setPoints(p); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [market.id]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(160, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [points]);

  const summary = useMemo(() => (points ? summarizeFundingRates(points, market.fundingIntervalHours ?? 1) : null), [points, market.fundingIntervalHours]);

  if (error) return <p className="px-3 py-3 text-xs text-text-dim">Funding history is unavailable right now.</p>;
  if (!points) return <div className="px-3 py-2"><Skeleton className="h-24 w-full" /></div>;
  if (!summary) return <p className="px-3 py-3 text-xs text-text-dim">No funding history yet.</p>;

  const H = 72;
  const max = Math.max(1e-12, ...points.map((p) => Math.abs(p.rate)));
  const step = width / points.length;
  const mid = H / 2;
  const hp = hover != null ? points[hover] : null;

  return (
    <div className="px-3 pb-2">
      <div className="mb-1.5 flex min-h-[16px] items-baseline justify-between gap-2 text-[11px]">
        {hp ? (
          <>
            <span className="text-text-dim">{new Date(hp.timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
            <span className={hp.rate > 0 ? 'text-red' : hp.rate < 0 ? 'text-green' : 'text-text-muted'}>{pct(hp.rate)}</span>
          </>
        ) : <span className="text-text-dim">Red: longs pay · Green: shorts pay</span>}
      </div>
      <div ref={wrap}>
        <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} className="block cursor-crosshair" role="img"
          aria-label={`Funding over ${DAYS} days: average ${pct(summary.average)} per interval, ${pct(summary.annualized, 2)} annualized`}
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.floor((e.clientX - r.left) / step); setHover(i >= 0 && i < points.length ? i : null); }}
          onPointerLeave={() => setHover(null)}>
          <line x1={0} x2={width} y1={mid} y2={mid} stroke="white" strokeOpacity="0.12" />
          {points.map((p, i) => {
            const h = (Math.abs(p.rate) / max) * (mid - 2);
            return <rect key={p.timestamp} x={i * step} y={p.rate >= 0 ? mid - h : mid} width={Math.max(1, step - 0.5)} height={Math.max(0.5, h)}
              fill={p.rate >= 0 ? 'var(--color-red)' : 'var(--color-green)'} opacity={hover == null || hover === i ? 0.8 : 0.35} />;
          })}
        </svg>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        <dt className="text-text-dim">7d average</dt><dd className="text-right font-data tabular-nums">{pct(summary.average)}</dd>
        <dt className="text-text-dim">Annualized</dt><dd className="text-right font-data tabular-nums">{pct(summary.annualized, 2)}</dd>
        <dt className="text-text-dim">7d total</dt><dd className="text-right font-data tabular-nums">{pct(summary.cumulative, 3)}</dd>
        <dt className="text-text-dim">Longs paid</dt><dd className="text-right font-data tabular-nums">{Math.round(summary.positiveShare * 100)}% of intervals</dd>
      </dl>
    </div>
  );
}
