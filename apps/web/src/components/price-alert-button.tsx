'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BellPlus, X } from 'lucide-react';
import type { Market } from '@polyperp/shared';
import { usePriceAlerts } from '@/lib/price-alert-store';
import { fmtPrice } from '@/lib/format-market';
import { pushToast } from '@/lib/toast-store';
import { Button, Input } from '@/components/ui';

/** Create and manage price alerts for one market. */
export function PriceAlertButton({ market }: { market: Market }) {
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  // Select the stable list and filter in a memo: a selector that returns a new
  // array on every read makes zustand re-render forever.
  const allAlerts = usePriceAlerts((s) => s.alerts);
  const alerts = useMemo(() => allAlerts.filter((a) => a.marketId === market.id), [allAlerts, market.id]);
  const { add, remove } = usePriceAlerts.getState();
  const dp = market.priceDecimals ?? 2;
  const active = alerts.filter((a) => a.triggeredAt == null).length;

  useEffect(() => { usePriceAlerts.getState().load(); }, []);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const create = () => {
    try {
      const a = add(market.id, market.symbol, Number(price), market.markPrice);
      pushToast(`Alert set: ${market.symbol} ${a.direction === 'above' ? '≥' : '≤'} $${fmtPrice(a.price, dp)}`, 'success');
      setPrice('');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Could not set alert', 'error');
    }
  };

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => { setOpen((o) => !o); setPrice(''); }} aria-expanded={open}
        aria-label={active ? `Price alerts, ${active} active` : 'Set a price alert'}
        className="hit-44 relative flex h-8 items-center gap-1.5 rounded-full border border-white/[0.08] px-2.5 text-xs text-text-muted transition-colors hover:border-white/[0.14] hover:text-white focus-ring">
        <BellPlus aria-hidden="true" size={13} />
        <span className="hidden sm:inline">Alert</span>
        {active > 0 && <span className="font-data tabular-nums text-white">{active}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label={`Price alerts for ${market.symbol}`}
          className="absolute right-0 top-full z-50 mt-2 w-[min(92vw,320px)] rounded-[14px] border border-white/[0.1] bg-[#111] p-4 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
          <p className="text-sm font-semibold">Price alert</p>
          <p className="mt-0.5 text-xs text-text-dim">Mark ${fmtPrice(market.markPrice, dp)}. Fires once when the mark reaches your price, while PerpsX is open.</p>
          <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <div className="flex-1"><Input label="Price" type="number" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)}
              hint={Number(price) > 0 ? (Number(price) >= market.markPrice ? 'Alerts when the mark rises to this price' : 'Alerts when the mark falls to this price') : undefined} /></div>
            <Button type="submit" size="sm" disabled={!(Number(price) > 0)}>Set</Button>
          </form>
          {alerts.length > 0 && (
            <ul className="mt-3 space-y-1.5 border-t border-white/[0.07] pt-3">
              {alerts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className={a.triggeredAt ? 'text-text-dim line-through' : ''}>
                    {a.direction === 'above' ? '≥' : '≤'} ${fmtPrice(a.price, dp)}
                    {a.triggeredAt && <span className="ml-2 text-xs no-underline">fired</span>}
                  </span>
                  <button type="button" onClick={() => remove(a.id)} aria-label="Delete alert" className="hit-44 rounded p-1 text-text-dim hover:text-white focus-ring"><X aria-hidden="true" size={13} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
