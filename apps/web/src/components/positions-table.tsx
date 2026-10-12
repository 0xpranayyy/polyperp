'use client';

import { Layers } from 'lucide-react';
import { useState } from 'react';
import clsx from 'clsx';
import type { Position } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { ShareTradeButton } from '@/components/share-trade';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { trackActivity } from '@/lib/activity-client';
import { pushToast } from '@/lib/toast-store';
import { Button } from './ui/button';
import { Badge, EmptyState, Input } from '@/components/ui';
import { liqDistancePct, isNearLiquidation } from '@/lib/risk';
import { fmtPrice } from '@/lib/format-market';
import { useMarketPrecision, usePriceDecimals } from '@/hooks/use-price-decimals';
import { CloseSizeError } from '@/lib/trading-tools';

export function PositionsTable({ positions, embedded = false }: { positions: Position[]; embedded?: boolean }) {
  const decimalsFor = usePriceDecimals();
  const precision = useMarketPrecision();
  const { token, refreshWallet, refreshPositions, available } = useStore(useShallow((s) => ({ token: s.token, refreshWallet: s.refreshWallet, refreshPositions: s.refreshPositions, available: s.wallet?.availableBalance ?? 0 })));
  const [tpslFor, setTpslFor] = useState<string | null>(null);
  // One inline tool open at a time: TP/SL, close, or margin.
  const [panel, setPanel] = useState<{ id: string; kind: 'close' | 'margin' } | null>(null);
  const [limitClose, setLimitClose] = useState('');
  const [marginDir, setMarginDir] = useState<'add' | 'remove'>('add');
  const [marginAmt, setMarginAmt] = useState('');
  const [confirmCloseAll, setConfirmCloseAll] = useState(false);
  const [tp, setTp] = useState('');
  const [sl, setSl] = useState('');
  const [busy, setBusy] = useState(false);

  const handleClose = async (p: Position, pct = 1, limitPrice?: number) => {
    if (!token) return;
    setBusy(true);
    try {
      await api.closePosition(token, p.id, { pct, limitPrice });
      if (pct === 1 && limitPrice == null) trackActivity(token, { type: 'position_closed', ref: `pc:${p.id}:${Date.now()}`, market: p.symbol, side: p.side });
      await refreshWallet();
      await refreshPositions();
      setPanel(null);
      pushToast(limitPrice
        ? `Reduce-only limit to close ${Math.round(pct * 100)}% of ${p.symbol} placed at $${fmtPrice(limitPrice, decimalsFor(p.marketId))}`
        : pct === 1 ? `Close submitted for ${p.symbol}` : `Close ${Math.round(pct * 100)}% of ${p.symbol} submitted`, 'success');
    } catch (e) {
      pushToast(e instanceof CloseSizeError || e instanceof Error ? e.message : 'Close failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const closeAll = async () => {
    if (!token) return;
    setBusy(true);
    let failed = 0;
    // Sequential: each close is its own signed order; a failure does not stop the rest.
    for (const p of positions) {
      try { await api.closePosition(token, p.id); } catch { failed += 1; }
    }
    await refreshWallet();
    await refreshPositions();
    setBusy(false);
    setConfirmCloseAll(false);
    pushToast(failed ? `Close submitted for ${positions.length - failed} of ${positions.length} positions. Check the rest.` : `Close submitted for all ${positions.length} positions`, failed ? 'error' : 'success');
  };

  const submitMargin = async (p: Position) => {
    if (!token) return;
    const amt = Number(marginAmt);
    if (!(amt > 0)) { pushToast('Enter an amount', 'error'); return; }
    if (marginDir === 'add' && amt > available) { pushToast(`Only $${available.toFixed(2)} is available to add`, 'error'); return; }
    if (marginDir === 'remove' && amt >= p.margin) { pushToast('You cannot remove all of a position\'s margin', 'error'); return; }
    setBusy(true);
    try {
      await api.updateMargin(token, p.marketId, marginDir === 'add' ? amt : -amt);
      await refreshWallet();
      await refreshPositions();
      setPanel(null);
      setMarginAmt('');
      pushToast(`${marginDir === 'add' ? 'Added' : 'Removed'} $${amt} ${marginDir === 'add' ? 'to' : 'from'} ${p.symbol} margin`, 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Margin update failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const togglePanel = (p: Position, kind: 'close' | 'margin') => {
    setTpslFor(null);
    setPanel((cur) => (cur?.id === p.id && cur.kind === kind ? null : { id: p.id, kind }));
    setLimitClose('');
    setMarginAmt('');
  };

  const openTpSl = (p: Position) => {
    setPanel(null);
    setTpslFor(p.id);
    setTp('');
    setSl('');
  };

  const submitTpSl = async (p: Position) => {
    if (!token) return;
    setBusy(true);
    try {
      await api.placePositionTpSl(token, {
        marketId: p.marketId,
        takeProfitPrice: tp ? parseFloat(tp) : undefined,
        stopLossPrice: sl ? parseFloat(sl) : undefined,
      });
      pushToast('TP / SL attached to position', 'success');
      setTpslFor(null);
      await refreshPositions();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'TP/SL failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (positions.length === 0) {
    return (
      <EmptyState icon={Layers} title="No open positions yet" description="Filled orders appear here while you have exposure in a market." />
    );
  }

  const wrapperClass = embedded ? '' : 'border border-border rounded-[var(--radius-panel)] overflow-hidden';

  return (
    <div className={wrapperClass}>
      {positions.length > 1 && (
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
          <span className="text-xs text-text-dim">{positions.length} open positions</span>
          <div className="flex items-center gap-2">
            {confirmCloseAll && <Button size="sm" variant="ghost" onClick={() => setConfirmCloseAll(false)}>Keep them</Button>}
            <Button size="sm" variant={confirmCloseAll ? 'primary' : 'ghost'} disabled={busy}
              onClick={() => (confirmCloseAll ? void closeAll() : setConfirmCloseAll(true))}>
              {confirmCloseAll ? `Close all ${positions.length} at market` : 'Close all'}
            </Button>
          </div>
        </div>
      )}
      <div className="hidden md:grid grid-cols-9 px-4 py-3 text-xs text-text-dim border-b border-border bg-surface">
        <span className="col-span-2">Market</span>
        <span>Side</span>
        <span className="text-right">Size</span>
        <span className="text-right">Entry</span>
        <span className="text-right">Mark</span>
        <span className="text-right">Liq</span>
        <span className="text-right">PnL</span>
        <span className="text-right">Action</span>
      </div>
      {positions.map((p) => (
        <div key={p.id} className="border-b border-border last:border-0">
          {/* Mobile card */}
          <div className="md:hidden px-4 py-3 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{p.symbol}</p>
                <p className="text-xs text-text-muted">{p.leverage}x · {p.marginMode}</p>
              </div>
              <Badge variant={p.side === 'long' ? 'green' : 'red'}>{p.side}</Badge>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <div>
                <p className="text-text-dim">Size</p>
                <p className="tabular-nums font-medium">{p.size.toFixed(precision(p.marketId).qty)}</p>
              </div>
              <div className="text-right">
                <p className="text-text-dim">Entry</p>
                <p className="tabular-nums">${fmtPrice(p.entryPrice, decimalsFor(p.marketId))}</p>
              </div>
              <div>
                <p className="text-text-dim">Mark</p>
                <p className="tabular-nums">${fmtPrice(p.markPrice, decimalsFor(p.marketId))}</p>
              </div>
              <div className="text-right">
                <p className="text-text-dim">PnL</p>
                <p className={clsx('tabular-nums font-medium', p.unrealizedPnl >= 0 ? 'text-green' : 'text-red')}>
                  {p.unrealizedPnl >= 0 ? '+' : ''}${p.unrealizedPnl.toFixed(2)}
                </p>
              </div>
              {p.liquidationPrice > 0 && (
                <div className="col-span-2">
                  <p className="text-text-dim">Liq price</p>
                  <p className="tabular-nums text-text-muted">
                    ${fmtPrice(p.liquidationPrice, decimalsFor(p.marketId))}
                    {(() => {
                      const d = liqDistancePct(p.markPrice, p.liquidationPrice, p.side);
                      if (d == null) return null;
                      const warn = isNearLiquidation(p.markPrice, p.liquidationPrice, p.side);
                      return (
                        <span className={clsx('ml-2 text-micro', warn ? 'text-red' : 'text-text-dim')}>
                          {(d * 100).toFixed(1)}% away
                        </span>
                      );
                    })()}
                  </p>
                </div>
              )}
            </div>
            <div className="flex gap-1.5 flex-wrap">
              <SharePosition position={p} />
              <Button variant="ghost" size="sm" onClick={() => openTpSl(p)}>TP/SL</Button>
              {p.marginMode === 'isolated' && <Button variant="ghost" size="sm" aria-expanded={panel?.id === p.id && panel.kind === 'margin'} onClick={() => togglePanel(p, 'margin')}>Margin</Button>}
              <Button variant="secondary" size="sm" aria-expanded={panel?.id === p.id && panel.kind === 'close'} onClick={() => togglePanel(p, 'close')}>Close</Button>
            </div>
          </div>

          {/* Desktop row */}
          <div className="hidden md:grid grid-cols-9 gap-0 px-4 py-3.5 items-center hover:bg-surface-2/50">
            <div className="col-span-2">
              <p className="text-sm font-medium">{p.symbol}</p>
              <p className="text-xs text-text-muted">{p.leverage}x · {p.marginMode}</p>
            </div>
            <Badge variant={p.side === 'long' ? 'green' : 'red'}>{p.side}</Badge>
            <span className="text-right text-sm tabular-nums">{p.size.toFixed(precision(p.marketId).qty)}</span>
            <span className="text-right text-sm tabular-nums text-text-muted">${fmtPrice(p.entryPrice, decimalsFor(p.marketId))}</span>
            <span className="text-right text-sm tabular-nums">${fmtPrice(p.markPrice, decimalsFor(p.marketId))}</span>
            <span className="text-right text-sm tabular-nums text-text-muted">
              {p.liquidationPrice > 0 ? (
                <>
                  ${fmtPrice(p.liquidationPrice, decimalsFor(p.marketId))}
                  {(() => {
                    const d = liqDistancePct(p.markPrice, p.liquidationPrice, p.side);
                    if (d == null) return null;
                    const warn = isNearLiquidation(p.markPrice, p.liquidationPrice, p.side);
                    return (
                      <span className={clsx('block text-micro', warn ? 'text-red' : 'text-text-dim')}>
                        {(d * 100).toFixed(1)}% away
                      </span>
                    );
                  })()}
                </>
              ) : '—'}
            </span>
            <span className={clsx('text-right text-sm tabular-nums font-medium', p.unrealizedPnl >= 0 ? 'text-green' : 'text-red')}>
              {p.unrealizedPnl >= 0 ? '+' : ''}${p.unrealizedPnl.toFixed(2)}
            </span>
            <div className="flex justify-end gap-1.5 flex-wrap">
              <SharePosition position={p} />
              <Button variant="ghost" size="sm" onClick={() => openTpSl(p)}>TP/SL</Button>
              {p.marginMode === 'isolated' && <Button variant="ghost" size="sm" aria-expanded={panel?.id === p.id && panel.kind === 'margin'} onClick={() => togglePanel(p, 'margin')}>Margin</Button>}
              <Button variant="secondary" size="sm" aria-expanded={panel?.id === p.id && panel.kind === 'close'} onClick={() => togglePanel(p, 'close')}>Close</Button>
            </div>
          </div>

          {panel?.id === p.id && panel.kind === 'close' && (
            <div className="px-4 pb-4 bg-surface/50">
              <p className="mb-2 pt-1 text-xs text-text-muted">Close at market (reduce-only, your slippage limit applies)</p>
              <div className="grid grid-cols-4 gap-1.5">
                {[0.25, 0.5, 0.75, 1].map((pct) => {
                  const pr = precision(p.marketId);
                  let qty: string;
                  try { qty = pct === 1 ? String(p.size) : String(Math.floor(p.size * pct * 10 ** pr.qty + 1e-9) / 10 ** pr.qty); } catch { qty = '—'; }
                  return (
                    <Button key={pct} size="sm" variant={pct === 1 ? 'primary' : 'secondary'} disabled={busy} onClick={() => void handleClose(p, pct)}>
                      <span className="flex flex-col leading-tight"><span>{pct * 100}%</span><span className="text-[10px] font-normal opacity-70 tabular-nums">{qty}</span></span>
                    </Button>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Input label="Or close all at a limit price" type="number" inputMode="decimal" placeholder={fmtPrice(p.markPrice, decimalsFor(p.marketId))} value={limitClose} onChange={(e) => setLimitClose(e.target.value)} />
                </div>
                <Button size="sm" variant="secondary" disabled={busy || !(Number(limitClose) > 0)} onClick={() => void handleClose(p, 1, Number(limitClose))}>Place limit close</Button>
              </div>
            </div>
          )}

          {panel?.id === p.id && panel.kind === 'margin' && (
            <div className="px-4 pb-4 bg-surface/50">
              <div className="flex items-center justify-between pt-1 text-xs text-text-muted">
                <span>Isolated margin <span className="tabular-nums text-white">${p.margin.toFixed(2)}</span></span>
                <span>Available <span className="tabular-nums text-white">${available.toFixed(2)}</span></span>
              </div>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
                <div role="radiogroup" aria-label="Margin direction" className="grid grid-cols-2 gap-1 rounded-[var(--radius-control)] border border-border bg-surface-2 p-1">
                  {(['add', 'remove'] as const).map((d) => (
                    <button key={d} type="button" role="radio" aria-checked={marginDir === d} onClick={() => setMarginDir(d)}
                      className={clsx('rounded-[calc(var(--radius-control)-4px)] px-3 py-2 text-xs font-medium capitalize focus-ring md:py-1.5', marginDir === d ? 'bg-white/[0.1] text-white' : 'text-text-muted hover:text-white')}>{d}</button>
                  ))}
                </div>
                <div className="flex-1"><Input label="Amount" type="number" inputMode="decimal" suffix="pUSD" value={marginAmt} onChange={(e) => setMarginAmt(e.target.value)} /></div>
                <Button size="sm" disabled={busy || !(Number(marginAmt) > 0)} onClick={() => void submitMargin(p)}>{marginDir === 'add' ? 'Add margin' : 'Remove margin'}</Button>
              </div>
              <p className="mt-2 text-xs text-text-dim">Adding margin moves the liquidation price away from the mark; removing it moves it closer.</p>
            </div>
          )}

          {tpslFor === p.id && (
            <div className="px-4 pb-4 flex flex-col sm:flex-row gap-2 sm:items-end bg-surface/50">
              <div className="flex-1 grid grid-cols-2 gap-2">
                <Input
                  label="Take profit"
                  type="number"
                  placeholder={p.side === 'long' ? 'Above mark' : 'Below mark'}
                  value={tp}
                  onChange={(e) => setTp(e.target.value)}
                />
                <Input
                  label="Stop loss"
                  type="number"
                  placeholder={p.side === 'long' ? 'Below mark' : 'Above mark'}
                  value={sl}
                  onChange={(e) => setSl(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setTpslFor(null)}>Cancel</Button>
                <Button size="sm" disabled={busy || (!tp && !sl)} onClick={() => void submitTpSl(p)}>
                  {busy ? 'Saving…' : 'Attach'}
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Share card for an open position. ROE is Polymarket's own (unrealized PnL over
 * the required initial margin): for isolated positions `margin` is the
 * position's equity, so dividing by it would understate the return. The mark is
 * taken from the same snapshot as the PnL so the card's numbers agree.
 */
function SharePosition({ position: p }: { position: Position }) {
  const market = useStore((s) => s.markets.find((m) => m.id === p.marketId));
  if (!market) return null;
  const snapshotMark = p.positionValue && p.size > 0 ? p.positionValue / p.size : p.markPrice;
  return (
    <ShareTradeButton market={market} card={{
      kind: 'open', side: p.side, leverage: p.leverage, marginMode: p.marginMode,
      entryPrice: p.entryPrice, markPrice: snapshotMark, size: p.size, pnl: p.unrealizedPnl,
      roePct: p.returnOnEquity != null && Number.isFinite(p.returnOnEquity) ? p.returnOnEquity * 100 : null,
      asOf: Date.parse(p.updatedAt) || Date.now(),
    }} />
  );
}
