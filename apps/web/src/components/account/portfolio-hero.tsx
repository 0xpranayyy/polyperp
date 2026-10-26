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

/**
 * Portfolio summary: account value with today's open PnL, the equity chart,
 * and a footer row of position value / available / in-margin / margin ratio. Display only;
 * the page supplies every value.
 */
export function PortfolioHero(p: PortfolioHeroProps) {
  const hasPositions = p.openPositions > 0;
  const h = health(p.marginRatio);
  return (
    <section aria-label="Account summary" className="surface-card overflow-hidden rounded-[var(--radius-panel)] border border-border">
      <div className="flex flex-col gap-4 px-5 pt-5 sm:flex-row sm:items-start sm:justify-between sm:px-7 sm:pt-7">
        <div>
          <p className="text-sm text-text-muted">Account value</p>
          <Money value={p.balance} className="mt-1 block text-[2.6rem] font-semibold leading-none sm:text-[3.25rem]" />
          <p className="mt-3 text-sm">
            {hasPositions ? (
              <>
                <span className={clsx('font-medium', p.unrealizedPnl >= 0 ? 'text-green' : 'text-red')}>
                  <Money value={p.unrealizedPnl} sign mutedCents={false} className="text-sm" />
                </span>
                <span className="text-text-dim"> unrealized across {p.openPositions} position{p.openPositions === 1 ? '' : 's'}</span>
              </>
            ) : (
              <span className="text-text-dim">No open positions</span>
            )}
          </p>
        </div>
        <div className="self-start"><Tabs size="sm" label="Equity range" active={p.range} onChange={(id) => p.onRangeChange(id as EquityRange)}
          tabs={EQUITY_RANGES.map((r) => ({ id: r.id, label: r.label }))} /></div>
      </div>

      <div className="mt-4 h-[220px] sm:h-[260px]">{p.chart}</div>

      <dl className="grid grid-cols-2 border-t border-border divide-x divide-border sm:grid-cols-4">
        <div className="px-5 py-4 sm:px-7">
          <dt className="text-xs text-text-muted">Open position value</dt>
          <dd className="mt-1"><Money value={p.positionValue} className="text-lg font-medium" /></dd>
        </div>
        <div className="px-5 py-4 sm:px-7">
          <dt className="text-xs text-text-muted">Available</dt>
          <dd className="mt-1"><Money value={p.available} className="text-lg font-medium" /></dd>
        </div>
        <div className="border-t border-border px-5 py-4 sm:border-t-0 sm:px-7">
          <dt className="text-xs text-text-muted">Margin used</dt>
          <dd className="mt-1"><Money value={p.marginUsed} className="text-lg font-medium" /></dd>
        </div>
        <div className="border-t border-border px-5 py-4 sm:border-t-0 sm:px-7">
          <dt className="flex items-center justify-between text-xs text-text-muted">
            Margin ratio
            {hasPositions && <span className={clsx('font-medium', h.tone)}>{h.label}</span>}
          </dt>
          <dd className="mt-1">
            <span className="text-lg font-medium tabular-nums">{hasPositions ? `${(p.marginRatio * 100).toFixed(1)}%` : "—"}</span>
            <span role="meter" aria-label="Margin ratio" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.marginRatio * 100)}
              className="mt-2 block h-1 overflow-hidden rounded-full bg-white/[0.07]">
              <span className={clsx('block h-full rounded-full transition-[width] duration-700', h.bar)} style={{ width: `${hasPositions ? Math.max(2, p.marginRatio * 100) : 0}%` }} />
            </span>
          </dd>
        </div>
      </dl>
    </section>
  );
}
