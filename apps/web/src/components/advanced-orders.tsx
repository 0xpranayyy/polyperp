'use client';

import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import type { Market } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { fmtPrice } from '@/lib/format-market';
import { buildLadder, crossingLegs, planTwap, type LadderLeg } from '@/lib/advanced-orders';
import { useTwap } from '@/lib/twap';
import { Button, Card, Input, Tabs } from '@/components/ui';

function SideSwitch({ side, onChange }: { side: 'buy' | 'sell'; onChange: (s: 'buy' | 'sell') => void }) {
  return (
    <div role="radiogroup" aria-label="Side" className="grid grid-cols-2 gap-1 rounded-[var(--radius-control)] border border-border bg-surface-2 p-1">
      {(['buy', 'sell'] as const).map((s) => (
        <button key={s} type="button" role="radio" aria-checked={side === s} onClick={() => onChange(s)}
          className={clsx('h-9 rounded-[calc(var(--radius-control)-4px)] text-sm font-semibold transition-colors focus-ring md:h-8',
            side === s ? (s === 'buy' ? 'bg-green text-black' : 'bg-red text-white') : 'text-text-muted hover:text-white')}>
          {s === 'buy' ? 'Long' : 'Short'}
        </button>
      ))}
    </div>
  );
}

/** Scale (ladder) and TWAP orders for the selected market. */
export function AdvancedOrders({ market }: { market: Market }) {
  const token = useStore((s) => s.token);
  const bestAsk = useStore((s) => (s.orderBook?.marketId === market.id ? s.orderBook.asks[0]?.price ?? null : null));
  const bestBid = useStore((s) => (s.orderBook?.marketId === market.id ? s.orderBook.bids[0]?.price ?? null : null));
  const [tab, setTab] = useState<'scale' | 'twap'>('scale');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [leverage, setLeverage] = useState(5);
  const [reduceOnly, setReduceOnly] = useState(false);
  const dp = market.priceDecimals ?? 2;
  const qd = market.quantityDecimals ?? 4;
  const lev = Math.min(leverage, market.maxLeverage || leverage);

  // ----- Scale -----
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [count, setCount] = useState('5');
  const [size, setSize] = useState('');
  const [postOnly, setPostOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const plan = useMemo<{ legs: LadderLeg[] | null; error: string | null }>(() => {
    if (!from || !to || !size) return { legs: null, error: null };
    try {
      return { legs: buildLadder({ fromPrice: Number(from), toPrice: Number(to), count: Number(count), totalSize: Number(size), priceDecimals: dp, quantityDecimals: qd, minSize: market.minOrderSize ?? 0 }), error: null };
    } catch (e) { return { legs: null, error: e instanceof Error ? e.message : 'Invalid ladder' }; }
  }, [from, to, count, size, dp, qd, market.minOrderSize]);
  const crossing = plan.legs ? crossingLegs(plan.legs, side, side === 'buy' ? bestAsk : bestBid) : [];
  const notional = plan.legs?.reduce((s, l) => s + l.price * l.size, 0) ?? 0;

  const placeScale = async () => {
    if (!token || !plan.legs) return;
    setBusy(true);
    try {
      const r = await api.placeScaleOrders(token, { marketId: market.id, side, legs: plan.legs, leverage: lev, marginMode: 'isolated', postOnly, reduceOnly });
      pushToast(r.rejected ? `${r.accepted} of ${plan.legs.length} orders placed. Rejected: ${r.errors[0]}` : `${r.accepted} scale orders placed`, r.rejected ? 'error' : 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Scale orders failed', 'error');
    } finally { setBusy(false); }
  };

  // ----- TWAP -----
  const [twapSize, setTwapSize] = useState('');
  const [slices, setSlices] = useState('10');
  const [minutes, setMinutes] = useState('30');
  const twapPlan = useMemo(() => {
    if (!twapSize) return { plan: null, error: null };
    try { return { plan: planTwap({ totalSize: Number(twapSize), slices: Number(slices), durationMinutes: Number(minutes), quantityDecimals: qd, minSize: market.minOrderSize ?? 0 }), error: null }; }
    catch (e) { return { plan: null, error: e instanceof Error ? e.message : 'Invalid TWAP' }; }
  }, [twapSize, slices, minutes, qd, market.minOrderSize]);
  const jobs = useTwap((s) => s.jobs);
  useEffect(() => { useTwap.getState().hydrate(); }, []);
  const marketJobs = useMemo(() => jobs.filter((j) => j.marketId === market.id), [jobs, market.id]);
  const running = marketJobs.some((j) => j.status === 'running');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [running]);

  // Warn before leaving while a TWAP is running in this tab.
  useEffect(() => {
    if (!running) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [running]);

  const startTwap = () => {
    if (!token || !twapPlan.plan) return;
    useTwap.getState().start({ marketId: market.id, symbol: market.symbol, side, sliceSizes: twapPlan.plan.sliceSizes, intervalMs: twapPlan.plan.intervalMs, leverage: lev, marginMode: 'isolated', reduceOnly }, token);
    pushToast(`TWAP started: ${twapPlan.plan.sliceSizes.length} slices on ${market.symbol}`, 'success');
  };

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">Advanced orders</p>
        <Tabs size="sm" label="Advanced order type" tabs={[{ id: 'scale', label: 'Scale' }, { id: 'twap', label: 'TWAP' }]} active={tab} onChange={(id) => setTab(id as 'scale' | 'twap')} />
      </div>
      <SideSwitch side={side} onChange={setSide} />
      <div className="grid grid-cols-2 gap-2">
        <Input label="Leverage" type="number" inputMode="numeric" suffix="×" value={String(leverage)} onChange={(e) => setLeverage(Math.max(1, Number(e.target.value) || 1))}
          hint={market.maxLeverage ? `Max ${market.maxLeverage}×, isolated` : undefined} />
        <label className="flex min-h-11 items-end gap-2 pb-2 text-xs text-text-muted md:min-h-0">
          <input type="checkbox" className="h-4 w-4 accent-white" checked={reduceOnly} onChange={(e) => setReduceOnly(e.target.checked)} />Reduce only
        </label>
      </div>

      {tab === 'scale' ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Input label="From price" type="number" inputMode="decimal" value={from} onChange={(e) => setFrom(e.target.value)} placeholder={fmtPrice(market.markPrice, dp)} />
            <Input label="To price" type="number" inputMode="decimal" value={to} onChange={(e) => setTo(e.target.value)} />
            <Input label="Orders" type="number" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} hint="2 to 20" />
            <Input label={`Total size (${market.symbol.replace(/-USD$/, '')})`} type="number" inputMode="decimal" value={size} onChange={(e) => setSize(e.target.value)} />
          </div>
          <label className="flex min-h-11 items-center gap-2 text-xs text-text-muted md:min-h-0">
            <input type="checkbox" className="h-4 w-4 accent-white" checked={postOnly} onChange={(e) => setPostOnly(e.target.checked)} />
            Post only (every order rests on the book; any that would take liquidity is rejected)
          </label>
          {plan.error && <p className="text-xs text-amber-300">{plan.error}</p>}
          {plan.legs && (
            <div className="rounded-[var(--radius-control)] border border-border bg-surface-2/40 p-2.5 text-xs">
              <ul className="max-h-36 space-y-1 overflow-y-auto font-data tabular-nums">
                {plan.legs.map((l, i) => (
                  <li key={i} className={clsx('flex justify-between', crossing.includes(l) && 'text-amber-300')}>
                    <span>${fmtPrice(l.price, dp)}</span><span className="text-text-muted">{l.size}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 flex justify-between border-t border-border pt-2 text-text-muted"><span>Notional</span><span className="font-data tabular-nums text-white">${notional.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span></p>
              {crossing.length > 0 && <p className="mt-1 text-amber-300">{crossing.length} order{crossing.length > 1 ? 's' : ''} would cross the book{postOnly ? ' and be rejected (post only)' : ' and fill immediately'}.</p>}
            </div>
          )}
          <Button loading={busy} disabled={!token || !plan.legs || busy} onClick={() => void placeScale()}>
            {plan.legs ? `Place ${plan.legs.length} ${side === 'buy' ? 'buy' : 'sell'} orders` : 'Place scale orders'}
          </Button>
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Input label={`Size (${market.symbol.replace(/-USD$/, '')})`} type="number" inputMode="decimal" value={twapSize} onChange={(e) => setTwapSize(e.target.value)} />
            <Input label="Slices" type="number" inputMode="numeric" value={slices} onChange={(e) => setSlices(e.target.value)} />
            <Input label="Minutes" type="number" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </div>
          {twapPlan.error && <p className="text-xs text-amber-300">{twapPlan.error}</p>}
          {twapPlan.plan && (
            <p className="text-xs text-text-muted">
              {twapPlan.plan.sliceSizes.length} market orders of about {twapPlan.plan.sliceSizes[0]} every {Math.round(twapPlan.plan.intervalMs / 1000)}s, each capped by your slippage limit.
            </p>
          )}
          <p className="text-xs text-text-dim">Runs in this browser tab. Closing or reloading the tab pauses it (you can resume); slices already filled stay filled. It stops at the first rejected slice. Background tabs may run slices late.</p>
          <Button disabled={!token || !twapPlan.plan || running} onClick={startTwap}>{running ? 'TWAP running on this market' : 'Start TWAP'}</Button>
          {marketJobs.map((j) => (
            <div key={j.id} className="rounded-[var(--radius-control)] border border-border p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className={j.side === 'buy' ? 'text-green' : 'text-red'}>{j.side === 'buy' ? 'Long' : 'Short'} TWAP · {j.done}/{j.sliceSizes.length} slices</span>
                <span className="text-text-muted">{j.status === 'running' && j.nextAt ? `next in ${Math.max(0, Math.ceil((j.nextAt - now) / 1000))}s` : j.status}</span>
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.08]"><div className="h-full bg-white/70" style={{ width: `${(j.done / j.sliceSizes.length) * 100}%` }} /></div>
              {j.error && <p className="mt-1.5 text-red">{j.error}</p>}
              {j.status === 'interrupted' && <p className="mt-1.5 text-amber-300">Paused when the page closed. Prices may have moved; nothing is sent until you resume.</p>}
              <div className="mt-2 flex justify-end gap-2">
                {j.status === 'running'
                  ? <Button size="sm" variant="secondary" onClick={() => useTwap.getState().stop(j.id)}>Stop</Button>
                  : <>
                      {j.status === 'interrupted' && token && <Button size="sm" onClick={() => useTwap.getState().resume(j.id, token)}>Resume {j.sliceSizes.length - j.done} slices</Button>}
                      <Button size="sm" variant="ghost" onClick={() => useTwap.getState().dismiss(j.id)}>Dismiss</Button>
                    </>}
              </div>
            </div>
          ))}
        </>
      )}
    </Card>
  );
}
