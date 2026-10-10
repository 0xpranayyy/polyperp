'use client';

import { useMemo, useState } from 'react';
import clsx from 'clsx';
import type { AssetClass, Market, Position } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';
import { signedUsdPrecise } from '@/lib/format-account';
import { assetClassFilter, shockPositions } from '@/lib/portfolio-risk';
import { Card } from '@/components/ui';

const PRESETS = [-20, -10, -5, 5, 10, 20];
const CLASSES: { id: AssetClass | 'all'; label: string }[] = [
  { id: 'all', label: 'All markets' }, { id: 'crypto', label: 'Crypto only' }, { id: 'equity', label: 'Stocks only' },
  { id: 'index', label: 'Indices only' }, { id: 'commodity', label: 'Commodities only' },
];

/** "If prices move X%": PnL change and liquidations across open positions. */
export function PortfolioRisk({ positions, markets }: { positions: Position[]; markets: Market[] }) {
  const [shock, setShock] = useState(-10);
  const [cls, setCls] = useState<AssetClass | 'all'>('all');
  const byId = useMemo(() => new Map(markets.map((m) => [m.id, m])), [markets]);
  const result = useMemo(
    () => shockPositions(positions, shock, assetClassFilter(cls, (id) => byId.get(id)?.assetClass)),
    [positions, shock, cls, byId],
  );
  if (result.rows.length === 0) return null;
  const anyCross = result.rows.some((r) => r.marginMode === 'cross');

  return (
    <section aria-labelledby="risk-heading" className="mb-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="risk-heading" className="text-sm font-semibold">Risk</h2>
          <p className="mt-0.5 text-xs text-text-dim">What happens to your open positions if prices move.</p>
        </div>
        <label className="text-xs text-text-muted">
          <span className="sr-only">Markets to move</span>
          <select value={cls} onChange={(e) => setCls(e.target.value as AssetClass | 'all')}
            className="h-9 rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-2 text-sm text-white focus:border-brand/50 focus:outline-none">
            {CLASSES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      </div>
      <Card padding={false}>
        <div className="border-b border-border p-4">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="shock" className="text-sm">Prices move</label>
            <span className={clsx('font-data text-lg font-semibold tabular-nums', shock < 0 ? 'text-red' : shock > 0 ? 'text-green' : '')}>{shock > 0 ? '+' : ''}{shock}%</span>
            <div className="ml-auto flex flex-wrap gap-1">
              {PRESETS.map((p) => (
                <button key={p} type="button" aria-pressed={shock === p} onClick={() => setShock(p)}
                  className={clsx('rounded-md px-2 py-1 font-data text-xs tabular-nums transition-colors focus-ring', shock === p ? 'bg-white text-black' : 'text-text-muted hover:bg-white/[0.06] hover:text-white')}>
                  {p > 0 ? '+' : ''}{p}%
                </button>
              ))}
            </div>
          </div>
          <input id="shock" type="range" min={-50} max={50} step={1} value={shock} onChange={(e) => setShock(Number(e.target.value))} className="mt-3 w-full" />
          <dl className="mt-3 grid grid-cols-3 gap-3 text-xs">
            <div><dt className="text-text-muted">PnL change</dt><dd className={clsx('mt-0.5 font-data text-base font-semibold tabular-nums', result.pnlChange > 0 ? 'text-green' : result.pnlChange < 0 ? 'text-red' : '')}>{signedUsdPrecise(result.pnlChange)}</dd></div>
            <div><dt className="text-text-muted">Would be liquidated</dt><dd className={clsx('mt-0.5 font-data text-base font-semibold tabular-nums', result.liquidated && 'text-red')}>{result.liquidated} of {result.rows.length}</dd></div>
            <div><dt className="text-text-muted">Within 10% of liquidation now</dt><dd className={clsx('mt-0.5 font-data text-base font-semibold tabular-nums', result.atRisk && 'text-amber-300')}>{result.atRisk}</dd></div>
          </dl>
        </div>
        <ul className="divide-y divide-border">
          {result.rows.map((r) => {
            const dp = byId.get(r.marketId)?.priceDecimals ?? 2;
            return (
              <li key={r.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[1.2fr_1fr_1fr_auto]">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', r.side === 'long' ? 'bg-green/10 text-green' : 'bg-red/10 text-red')}>{r.side}</span>
                  <span className="truncate font-medium">{r.symbol}</span>
                </span>
                <span className="text-xs text-text-muted sm:order-none">
                  Liq {r.liquidationPrice ? `$${fmtPrice(r.liquidationPrice, dp)}` : '—'}
                  {r.moveToLiquidationPct != null && <span className={clsx('ml-1 font-data tabular-nums', Math.abs(r.moveToLiquidationPct) < 10 && 'text-amber-300')}>({r.moveToLiquidationPct > 0 ? '+' : ''}{r.moveToLiquidationPct.toFixed(1)}%)</span>}
                </span>
                <span className="hidden font-data text-xs text-text-muted tabular-nums sm:block">${fmtPrice(r.mark, dp)} → ${fmtPrice(r.markAfter, dp)}</span>
                <span className="text-right">
                  {r.liquidated
                    ? <span className="rounded-md bg-red/15 px-2 py-0.5 text-xs font-semibold text-red">Liquidated</span>
                    : <span className={clsx('font-data tabular-nums', r.pnlChange > 0 ? 'text-green' : r.pnlChange < 0 ? 'text-red' : 'text-text-muted')}>{signedUsdPrecise(r.pnlChange)}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-border px-4 py-2.5 text-[11px] text-text-dim">
          Uses each position&apos;s current liquidation price from Polymarket and ignores funding and fees.{anyCross ? ' Cross-margin liquidation prices shift as your account equity changes, so treat those results as indicative.' : ''}
        </p>
      </Card>
    </section>
  );
}
