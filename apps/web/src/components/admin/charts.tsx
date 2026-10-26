'use client';

import { useId, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

/**
 * Team dashboard charts. One series per chart in the brand colour, recessive
 * grid, a crosshair tooltip on hover/focus, and a screen-reader table. Status
 * changes use green/red with an arrow and a sign, never colour alone.
 */

export interface Point { t: string; v: number }

const W = 600;
const H = 160;
const PAD = { top: 12, right: 8, bottom: 22, left: 8 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
}

export function AreaChart({ title, points, format, bucket }: { title: string; points: Point[]; format: (v: number) => string; bucket: 'hour' | 'day' }) {
  const gid = useId().replace(/:/g, '');
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...points.map((p) => p.v)));
  const x = (i: number) => PAD.left + (points.length <= 1 ? 0 : (i / (points.length - 1)) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = points.length ? `${line}L${x(points.length - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : '';
  const label = (t: string) => {
    const d = new Date(t);
    return bucket === 'hour' ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };
  const total = points.reduce((s, p) => s + p.v, 0);
  const hp = hover != null ? points[hover] : null;

  const pick = (clientX: number) => {
    const el = ref.current;
    if (!el || !points.length) return;
    const r = el.getBoundingClientRect();
    const rel = ((clientX - r.left) / r.width) * W;
    const i = Math.round(((rel - PAD.left) / (W - PAD.left - PAD.right)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  };

  return (
    <figure className="relative px-4 pb-3 pt-2">
      <figcaption className="mb-1 flex items-baseline justify-between gap-3 text-xs">
        <span className="text-text-muted">{title}</span>
        <span className="font-data tabular-nums text-text-dim">{hp ? `${label(hp.t)} · ${format(hp.v)}` : `Total ${format(total)}`}</span>
      </figcaption>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="block h-40 w-full touch-none outline-none" role="img" aria-label={`${title}: total ${format(total)}`}
        tabIndex={0} onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((h) => Math.min(points.length - 1, (h ?? -1) + 1));
          if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? points.length) - 1));
          if (e.key === 'Escape') setHover(null);
        }}>
        <defs>
          <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-brand)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.5, 1].map((f) => (
          <g key={f}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(max * f)} y2={y(max * f)} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 4" />
            <text x={W - PAD.right} y={y(max * f) - 3} textAnchor="end" className="fill-text-ghost font-data" fontSize="10">{format(max * f)}</text>
          </g>
        ))}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.12)" />
        {area && <path d={area} fill={`url(#g${gid})`} />}
        {line && <path d={line} fill="none" stroke="var(--color-brand)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
        {points.length > 0 && [0, Math.floor((points.length - 1) / 2), points.length - 1].map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} className="fill-text-dim" fontSize="10">{label(points[i].t)}</text>
        ))}
        {hp && hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={y(0)} stroke="rgba(255,255,255,0.25)" />
            <circle cx={x(hover)} cy={y(hp.v)} r="5" fill="var(--color-brand)" stroke="#000" strokeWidth="2" />
          </g>
        )}
      </svg>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>{points.map((p) => <tr key={p.t}><th scope="row">{label(p.t)}</th><td>{format(p.v)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

/** Change against the previous period. `goodWhen` says which direction is good news. */
export function Delta({ current, previous, goodWhen = 'up' }: { current: number; previous: number; goodWhen?: 'up' | 'down' }) {
  if (previous === 0 && current === 0) return <span className="inline-flex items-center gap-0.5 text-[11px] text-text-dim"><Minus aria-hidden="true" size={11} />no change</span>;
  if (previous === 0) return <span className="text-[11px] text-text-dim">new this period</span>;
  const pct = ((current - previous) / previous) * 100;
  const up = pct > 0;
  const flat = Math.abs(pct) < 0.5;
  const good = flat ? null : (up ? goodWhen === 'up' : goodWhen === 'down');
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={clsx('inline-flex items-center gap-0.5 font-data text-[11px] tabular-nums', good === true && 'text-green', good === false && 'text-red', good === null && 'text-text-dim')}>
      <Icon aria-hidden="true" size={11} />{flat ? '0%' : `${up ? '+' : '−'}${Math.abs(pct) >= 1000 ? '999+' : Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}%`}
      <span className="sr-only"> versus the previous period</span>
    </span>
  );
}

export function Kpi({ label, value, current, previous, goodWhen, hint }: { label: string; value: string; current: number; previous: number; goodWhen?: 'up' | 'down'; hint?: string }) {
  return (
    <div className="min-w-0 px-4 py-3.5" title={hint}>
      <dt className="truncate text-xs text-text-muted">{label}</dt>
      <dd className="mt-1 truncate font-data text-xl font-semibold tabular-nums">{value}</dd>
      <dd className="mt-0.5"><Delta current={current} previous={previous} goodWhen={goodWhen} /></dd>
    </div>
  );
}

/** Funnel as horizontal bars, with the step-to-step conversion. */
export function Funnel({ steps }: { steps: { step: string; value: number }[] }) {
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className="space-y-2.5 px-4 py-4">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].value : null;
        const conv = prev ? (s.value / prev) * 100 : null;
        return (
          <li key={s.step}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
              <span className="text-text-muted">{s.step}</span>
              <span className="font-data tabular-nums">{s.value.toLocaleString()}{conv != null && <span className="ml-2 text-text-dim">{conv.toFixed(conv < 10 ? 1 : 0)}% of previous</span>}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/[0.05]">
              <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(s.value ? 1.5 : 0, (s.value / max) * 100)}%` }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Ranked bars for counts (e.g. failure reasons). */
export function RankBars({ rows, empty }: { rows: { label: string; value: number }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="px-4 py-6 text-center text-sm text-text-muted">{empty}</p>;
  return (
    <ul className="space-y-2 px-4 py-4">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-xs">
          <span className="truncate text-text-muted">{r.label.replace(/_/g, ' ')}</span>
          <span className="font-data tabular-nums">{r.value.toLocaleString()}</span>
          <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-white/[0.05]"><div className="h-full rounded-full bg-white/60" style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** Weekly retention cohorts: one hue, darker = more of the cohort came back. */
export function RetentionGrid({ rows }: { rows: { week: string; size: number; weeks: (number | null)[] }[] }) {
  const data = useMemo(() => rows.filter((r) => r.size > 0), [rows]);
  if (!data.length) return <p className="px-4 py-6 text-center text-sm text-text-muted">No cohorts yet. Retention appears once wallets have been active for a week.</p>;
  return (
    <div className="data-table-scroll">
      <table className="data-table w-full min-w-[520px] text-xs">
        <thead className="text-text-muted">
          <tr className="border-b border-border">
            <th scope="col" className="px-4 py-2 text-left font-medium">First week</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Wallets</th>
            {[1, 2, 3, 4].map((k) => <th key={k} scope="col" className="px-2 py-2 text-center font-medium">Week {k}</th>)}
          </tr>
        </thead>
        <tbody className="font-data tabular-nums">
          {data.map((r) => (
            <tr key={r.week} className="border-b border-border/60 last:border-0">
              <th scope="row" className="px-4 py-1.5 text-left font-normal text-text-muted">{new Date(`${r.week}T00:00:00Z`).toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' })}</th>
              <td className="px-2 py-1.5 text-right">{r.size}</td>
              {r.weeks.map((v, k) => (
                <td key={k} className="px-1 py-1">
                  {v == null ? <span className="block text-center text-text-ghost">·</span> : (
                    <span className={clsx('block rounded-md px-2 py-1 text-center', v >= 0.35 ? 'text-black' : 'text-white')}
                      style={{ background: `color-mix(in srgb, var(--color-brand) ${Math.round(8 + v * 82)}%, transparent)` }}>
                      {Math.round(v * 100)}%
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
