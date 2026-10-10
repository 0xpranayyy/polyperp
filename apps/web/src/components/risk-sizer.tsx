'use client';

import { useMemo, useState } from 'react';
import { Calculator, ChevronDown } from 'lucide-react';
import clsx from 'clsx';
import type { Market } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';
import { riskSize } from '@/lib/risk-sizing';
import { Input } from '@/components/ui';

/**
 * "Size by risk": choose how much to lose if the stop is hit, and the ticket
 * gets the size (and the stop as its stop loss).
 */
export function RiskSizer({ market, side, entry, leverage, available, onApply }: {
  market: Market;
  side: 'buy' | 'sell';
  entry: number;
  leverage: number;
  available: number | null;
  onApply: (size: number, stop: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'usd' | 'pct'>('usd');
  const [risk, setRisk] = useState('');
  const [stop, setStop] = useState('');
  const dp = market.priceDecimals ?? 2;
  const riskUsd = mode === 'usd' ? Number(risk) : available != null ? (Number(risk) / 100) * available : NaN;

  const result = useMemo(() => {
    if (!risk || !stop) return null;
    try {
      return { ok: riskSize({
        side, entry, stop: Number(stop), riskUsd, leverage,
        quantityDecimals: market.quantityDecimals ?? 4, minOrderSize: market.minOrderSize,
        maintenanceMarginPct: market.maintenanceMarginPct, available: available ?? undefined,
      }) };
    } catch (e) { return { error: e instanceof Error ? e.message : 'Check the inputs' }; }
  }, [risk, stop, side, entry, riskUsd, leverage, market, available]);

  return (
    <div className="rounded-[var(--radius-control)] border border-border">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-xs text-text-muted transition-colors hover:text-white focus-ring rounded-[var(--radius-control)]">
        <span className="flex items-center gap-2"><Calculator aria-hidden="true" size={13} />Size by risk</span>
        <ChevronDown aria-hidden="true" size={13} className={clsx('transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-2.5 border-t border-border p-3">
          <div className="grid grid-cols-2 gap-2">
            <Input label={mode === 'usd' ? 'Risk (pUSD)' : 'Risk (% of available)'} type="number" inputMode="decimal" value={risk}
              onChange={(e) => setRisk(e.target.value)} placeholder={mode === 'usd' ? '50' : '1'} />
            <Input label={`Stop price (${side === 'buy' ? 'below' : 'above'} entry)`} type="number" inputMode="decimal" value={stop}
              onChange={(e) => setStop(e.target.value)} placeholder={fmtPrice(side === 'buy' ? entry * 0.98 : entry * 1.02, dp)} />
          </div>
          {available != null && (
            <div role="radiogroup" aria-label="Risk unit" className="flex gap-1 text-[11px]">
              {(['usd', 'pct'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => { setMode(m); setRisk(''); }}
                  className={clsx('rounded-md px-2 py-1 transition-colors focus-ring', mode === m ? 'bg-white/[0.08] text-white' : 'text-text-dim hover:text-white')}>
                  {m === 'usd' ? 'pUSD' : '% of available'}
                </button>
              ))}
            </div>
          )}
          {result?.error && <p className="text-xs text-amber-300">{result.error}</p>}
          {result?.ok && (
            <>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-text-muted">Size</dt><dd className="text-right font-data tabular-nums">{result.ok.size}</dd>
                <dt className="text-text-muted">Notional</dt><dd className="text-right font-data tabular-nums">${result.ok.notional.toLocaleString(undefined, { maximumFractionDigits: 2 })}</dd>
                <dt className="text-text-muted">Margin at {leverage}×</dt><dd className="text-right font-data tabular-nums">${result.ok.margin.toLocaleString(undefined, { maximumFractionDigits: 2 })}</dd>
                <dt className="text-text-muted">Loss at stop</dt><dd className="text-right font-data tabular-nums text-red">−${result.ok.lossAtStop.toFixed(2)} ({result.ok.stopDistancePct.toFixed(2)}%)</dd>
                <dt className="text-text-muted">Est. liquidation</dt><dd className="text-right font-data tabular-nums">${fmtPrice(result.ok.estLiquidation, dp)}</dd>
              </dl>
              {result.ok.warnings.map((w) => <p key={w} className="text-xs text-amber-300">{w}</p>)}
              <p className="text-[11px] text-text-dim">Before fees and slippage. Entry ${fmtPrice(entry, dp)}{' '}(the {entry === market.markPrice ? 'mark price' : 'limit price'}).</p>
              <button type="button" onClick={() => onApply(result.ok.size, Number(stop))}
                className="h-9 w-full rounded-[var(--radius-control)] bg-white/[0.08] text-xs font-semibold text-white transition-colors hover:bg-white/[0.14] focus-ring">
                Use size {result.ok.size} and set stop loss
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
