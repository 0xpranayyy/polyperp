'use client';

import type { ReactNode } from 'react';
import clsx from 'clsx';
import { Money, Tabs } from '@/components/ui';
import { EQUITY_RANGES, type EquityRange } from '@/components/equity-chart-options';

export interface PortfolioHeroProps {
  balance: number | null;
  available: number | null;
  marginUsed: number | null;
  positionValue: number | null;
  unrealizedPnl: number;
  openPositions: number;
  /** Maintenance margin ÷ account value, 0..1. */
  marginRatio: number;
  range: EquityRange;
  onRangeChange: (r: EquityRange) => void;
  chart: ReactNode;
}

function health(ratio: number) {
  if (ratio >= 0.7) return { label: 'High risk', tone: 'text-red', bar: 'bg-red' };
  if (ratio >= 0.4) return { label: 'Elevated', tone: 'text-amber-300', bar: 'bg-amber-300' };
  return { label: 'Healthy', tone: 'text-green', bar: 'bg-green' };
}

/** Compact account summary paired with the account's reported equity history. */
export function PortfolioHero(p: PortfolioHeroProps) {
  const hasPositions = p.openPositions > 0;
  const h = health(p.marginRatio);
  const pnlTone = p.unrealizedPnl >= 0 ? 'text-green' : 'text-red';
  const metrics = [
    { label: 'Position value', value: <Money value={p.positionValue} className="text-base font-medium" /> },
    { label: 'Available', value: <Money value={p.available} className="text-base font-medium" /> },
    { label: 'Margin used', value: <Money value={p.marginUsed} className="text-base font-medium" /> },
    {
      label: 'Margin ratio',
      value: (
        <>
          <span className="text-base font-medium tabular-nums">{hasPositions ? `${(p.marginRatio * 100).toFixed(1)}%` : '—'}</span>
          {hasPositions && <span className={clsx('ml-2 text-[10px] font-medium', h.tone)}>{h.label}</span>}
          <span role="meter" aria-label="Margin ratio" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.marginRatio * 100)} className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/[0.07]">
            <span className={clsx('block h-full rounded-full transition-[width] duration-700', h.bar)} style={{ width: `${hasPositions ? Math.max(2, p.marginRatio * 100) : 0}%` }} />
          </span>
        </>
      ),
    },
  ];

  return (
    <section aria-label="Account summary" className="surface-card overflow-hidden rounded-[var(--radius-panel)] border border-border">
      <div className="grid min-w-0 lg:grid-cols-[minmax(270px,0.72fr)_minmax(0,1.6fr)]">
        <div className="flex min-w-0 flex-col">
          <div className="px-5 py-5 sm:px-6 sm:py-6">
            <p className="text-xs font-medium text-text-muted">Account value</p>
            <Money value={p.balance} className="mt-2 block text-[2.35rem] font-semibold leading-none tracking-tight sm:text-[2.75rem]" />
            <div className="mt-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] text-text-dim">Unrealized P&amp;L</p>
                <p className={clsx('mt-0.5 font-data text-sm font-semibold tabular-nums', hasPositions ? pnlTone : 'text-text-muted')}>
                  {hasPositions ? <Money value={p.unrealizedPnl} sign mutedCents={false} className="text-sm" /> : '—'}
                </p>
              </div>
              <span className="rounded-full border border-white/[0.08] bg-white/[0.025] px-2.5 py-1 text-[11px] text-text-muted">
                {p.openPositions} open {p.openPositions === 1 ? 'position' : 'positions'}
              </span>
            </div>
          </div>

          <dl className="mt-auto grid grid-cols-2 border-t border-border">
            {metrics.map((metric, index) => (
              <div key={metric.label} className={clsx(
                'min-w-0 px-5 py-3.5 sm:px-6',
                index % 2 === 1 && 'border-l border-border',
                index > 1 && 'border-t border-border',
              )}>
                <dt className="text-[11px] text-text-dim">{metric.label}</dt>
                <dd className="mt-1 font-data tabular-nums">{metric.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="flex min-h-[260px] min-w-0 flex-col border-t border-border lg:border-l lg:border-t-0">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div>
              <p className="text-sm font-semibold">Equity</p>
              <p className="mt-0.5 text-[11px] text-text-dim">Reported account value over time</p>
            </div>
            <Tabs size="sm" label="Equity range" active={p.range} onChange={(id) => p.onRangeChange(id as EquityRange)}
              tabs={EQUITY_RANGES.map((r) => ({ id: r.id, label: r.label }))} />
          </div>
          <div className="h-[220px] min-h-0 flex-1 px-2 pb-2 sm:h-[260px] sm:px-3">{p.chart}</div>
        </div>
      </div>
    </section>
  );
}
