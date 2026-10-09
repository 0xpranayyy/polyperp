'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Download } from 'lucide-react';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { getFeatureFlags } from '@/lib/feature-flags';
import { signedUsd } from '@/lib/format-account';
import { PNL_RANGES, summarizePnl, type PnlInterval, type PnlPoint, type PnlRange } from '@/lib/pnl';
import { Button, Card, Skeleton, Tabs } from '@/components/ui';

/** Buckets are stamped with their last active hour, not their start: label accordingly. */
function bucketLabel(ts: number, interval: PnlInterval): string {
  const d = new Date(ts);
  if (interval === '1w') return `Week incl. ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  if (interval === '1d') return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function PnlBars({ points, interval }: { points: PnlPoint[]; interval: PnlInterval }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = 180;
  const PAD = 10;
  const summary = useMemo(() => summarizePnl(points), [points]);
  const maxBar = Math.max(1e-9, ...points.map((p) => Math.abs(p.pnl)));
  const cumAbs = Math.max(1e-9, ...summary.cumulative.map((c) => Math.abs(c.value)));
  // Bars and the running total share one zero line at mid-height (each with its
  // own magnitude scale), so a positive total is always drawn above it.
  const zeroY = H / 2;
  const step = (width - PAD * 2) / Math.max(1, points.length);
  const barW = Math.max(2, Math.min(28, step * 0.62));
  const x = (i: number) => PAD + i * step + step / 2;
  const cy = (v: number) => zeroY - (v / cumAbs) * (H / 2 - PAD);
  const line = summary.cumulative.map((c, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${cy(c.value).toFixed(1)}`).join(' ');
  const hp = hover != null ? points[hover] : null;

  return (
    <div ref={wrap} className="relative overflow-hidden">
      <div className="mb-2 flex min-h-[20px] items-baseline justify-between gap-3 text-xs">
        {hp ? (
          <>
            <span className="text-text-muted">{bucketLabel(hp.timestamp, interval)}</span>
            <span className="font-data tabular-nums">
              <span className={hp.pnl >= 0 ? 'text-green' : 'text-red'}>{signedUsd(hp.pnl)}</span>
              <span className="ml-3 text-text-dim">Running {signedUsd(summary.cumulative[hover!].value)}</span>
            </span>
          </>
        ) : (
          <span className="flex items-center gap-4 text-text-dim">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-green/80" />Realized per period</span>
            <span className="flex items-center gap-1.5"><span className="h-px w-3 bg-white/70" />Running total</span>
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${width} ${H}`} width={width} height={H} className="block cursor-crosshair" role="img"
        aria-label={`Realized PnL chart: ${points.length} periods, total ${signedUsd(summary.total)}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.floor((e.clientX - r.left - PAD) / step);
          setHover(i >= 0 && i < points.length ? i : null);
        }}
        onPointerLeave={() => setHover(null)}>
        <line x1={PAD} x2={width - PAD} y1={zeroY} y2={zeroY} stroke="white" strokeOpacity="0.12" />
        {points.map((p, i) => {
          const h = (Math.abs(p.pnl) / maxBar) * (H / 2 - PAD);
          return (
            <rect key={p.timestamp} x={x(i) - barW / 2} y={p.pnl >= 0 ? zeroY - h : zeroY} width={barW} height={Math.max(1, h)} rx="1.5"
              fill={p.pnl >= 0 ? 'var(--color-green)' : 'var(--color-red)'} opacity={hover == null || hover === i ? 0.85 : 0.35} />
          );
        })}
        {points.length > 1 && <path d={line} fill="none" stroke="white" strokeOpacity="0.75" strokeWidth="1.5" strokeLinejoin="round" />}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="white" strokeOpacity="0.2" strokeDasharray="2 3" />}
      </svg>
    </div>
  );
}

export function RealizedPnl({ token }: { token: string }) {
  const [range, setRange] = useState<PnlRange>('30d');
  const [points, setPoints] = useState<PnlPoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cfg = PNL_RANGES.find((r) => r.id === range)!;

  useEffect(() => {
    let cancelled = false;
    setPoints(null);
    setError(null);
    api.getRealizedPnl(token, cfg.interval, cfg.days)
      .then((p) => { if (!cancelled) setPoints(p); })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load realized PnL'); });
    return () => { cancelled = true; };
  }, [token, cfg.interval, cfg.days]);

  const s = useMemo(() => (points ? summarizePnl(points) : null), [points]);
  const exportCsv = () => points && downloadCsv(
    `perpsx-realized-pnl-${range}-${new Date().toISOString().slice(0, 10)}.csv`,
    ['period_timestamp', 'period', 'realized_pnl_usd'],
    points.map((p) => [new Date(p.timestamp).toISOString(), bucketLabel(p.timestamp, cfg.interval), p.pnl.toFixed(2)]),
  );

  return (
    <section aria-labelledby="realized-heading" className="mb-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="realized-heading" className="text-sm font-semibold">Realized PnL</h2>
          <p className="mt-0.5 text-xs text-text-dim">Profit and loss locked in by closed trades, {cfg.bucketLabel}, as reported by Polymarket Perps.</p>
        </div>
        <div className="flex items-center gap-2">
          {getFeatureFlags().csvExport && points && points.length > 0 && (
            <Button variant="ghost" size="sm" onClick={exportCsv}><Download aria-hidden="true" size={14} />CSV</Button>
          )}
          <Tabs size="sm" label="Realized PnL range" tabs={PNL_RANGES.map((r) => ({ id: r.id, label: r.label }))} active={range} onChange={(id) => setRange(id as PnlRange)} />
        </div>
      </div>

      <Card padding={false}>
        <div className="grid grid-cols-2 border-b border-border md:grid-cols-4 [&>div]:px-4 [&>div]:py-3.5 max-md:[&>div:nth-child(-n+2)]:border-b max-md:[&>div:nth-child(odd)]:border-r md:[&>div:not(:last-child)]:border-r [&>div]:border-border">
          {[
            { label: `Realized, ${cfg.label}`, value: s ? signedUsd(s.total) : null, tone: s ? (s.total > 0 ? 'text-green' : s.total < 0 ? 'text-red' : '') : '' },
            { label: 'Best period', value: s ? (s.best ? signedUsd(s.best.pnl) : '—') : null, sub: s?.best ? bucketLabel(s.best.timestamp, cfg.interval) : undefined, tone: s?.best ? 'text-green' : '' },
            { label: 'Worst period', value: s ? (s.worst ? signedUsd(s.worst.pnl) : '—') : null, sub: s?.worst ? bucketLabel(s.worst.timestamp, cfg.interval) : undefined, tone: s?.worst ? 'text-red' : '' },
            { label: 'Profitable periods', value: s ? (s.winRate != null ? `${Math.round(s.winRate * 100)}%` : '—') : null, sub: s && s.winRate != null ? `${s.winning} of ${s.winning + s.losing}` : undefined, tone: '' },
          ].map((st) => (
            <div key={st.label} className="min-w-0">
              <p className="truncate text-xs text-text-muted">{st.label}</p>
              {st.value == null && !error ? <Skeleton className="mt-1.5 h-6 w-20" /> : (
                <p className={clsx('mt-1 truncate font-data text-lg font-semibold tabular-nums', st.tone)}>{st.value ?? '—'}</p>
              )}
              {st.sub && <p className="truncate text-[11px] text-text-dim">{st.sub}</p>}
            </div>
          ))}
        </div>

        <div className="p-4">
          {error ? (
            <p role="alert" className="py-8 text-center text-sm text-text-muted">Realized PnL is unavailable right now. {error}</p>
          ) : points == null ? (
            <Skeleton className="h-[200px] w-full" />
          ) : points.length === 0 ? (
            <p className="py-10 text-center text-sm text-text-muted">No realized PnL in the last {cfg.days === 365 ? 'year' : `${cfg.days} days`}. It appears here once you close or reduce a position.</p>
          ) : (
            <PnlBars points={points} interval={cfg.interval} />
          )}
        </div>

        {points && points.length > 0 && (
          <ul className="divide-y divide-border border-t border-border">
            {[...points].reverse().slice(0, 8).map((p) => (
              <li key={p.timestamp} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span className="text-text-muted">{bucketLabel(p.timestamp, cfg.interval)}</span>
                <span className={clsx('font-data tabular-nums', p.pnl > 0 ? 'text-green' : p.pnl < 0 ? 'text-red' : 'text-text-muted')}>{signedUsd(p.pnl)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
