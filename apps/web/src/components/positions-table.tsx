'use client';

import { Layers, X } from 'lucide-react';
import { useState } from 'react';
import clsx from 'clsx';
import type { Position } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { ShareTradeButton } from '@/components/share-trade';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { Button } from './ui/button';
import { Badge, Dialog, DialogActions, EmptyState, Input } from '@/components/ui';
import { liqDistancePct, isNearLiquidation } from '@/lib/risk';
import { fmtPrice, fmtUsd } from '@/lib/format-market';
import { useMarketPrecision, usePriceDecimals } from '@/hooks/use-price-decimals';
import { closeQuantity, CloseSizeError } from '@/lib/trading-tools';
import { useBetaClientStatus } from '@/lib/beta-client';
import { MarketIcon } from '@/components/market-icon';

const CLOSE_PERCENTAGES = [0.25, 0.5, 0.75, 1] as const;

export function PositionsTable({ positions, embedded = false }: { positions: Position[]; embedded?: boolean }) {
  const betaStatus = useBetaClientStatus();
  const recoveryOnly = betaStatus === 'recovery_only';
  const decimalsFor = usePriceDecimals();
  const precision = useMarketPrecision();
  const { token, refreshWallet, refreshPositions, available } = useStore(useShallow((s) => ({ token: s.token, refreshWallet: s.refreshWallet, refreshPositions: s.refreshPositions, available: s.wallet?.availableBalance ?? 0 })));
  const markets = useStore((s) => s.markets);
  const [tpslFor, setTpslFor] = useState<string | null>(null);
  // One inline tool open at a time: TP/SL, close, or margin.
  const [panel, setPanel] = useState<{ id: string; kind: 'close' | 'margin' } | null>(null);
  const [limitClose, setLimitClose] = useState('');
  const [closePct, setClosePct] = useState(1);
  const [closeType, setCloseType] = useState<'market' | 'limit'>('market');
  const [marginDir, setMarginDir] = useState<'add' | 'remove'>('add');
  const [marginAmt, setMarginAmt] = useState('');
  const [confirmCloseAll, setConfirmCloseAll] = useState(false);
  const [closeAllProgress, setCloseAllProgress] = useState<{ completed: number; total: number; symbol: string } | null>(null);
  const [tp, setTp] = useState('');
  const [sl, setSl] = useState('');
  const [busy, setBusy] = useState(false);

  const handleClose = async (p: Position, pct = 1, limitPrice?: number) => {
    if (!token) return;
    setBusy(true);
    try {
      await api.closePosition(token, p.id, { pct, limitPrice });
      await refreshWallet();
      await refreshPositions();
      setPanel(null);
      pushToast(limitPrice
        ? `Reduce-only limit close (${Math.round(pct * 100)}%) placed for ${p.symbol} at $${fmtPrice(limitPrice, decimalsFor(p.marketId))}. Track it in Open Orders.`
        : `Reduce-only market close (${Math.round(pct * 100)}%) submitted for ${p.symbol}. Check Positions and Open Orders to confirm the fill.`, 'success');
    } catch (e) {
      pushToast(e instanceof CloseSizeError || e instanceof Error ? e.message : 'Close failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const closeAll = async () => {
    if (!token || positions.length === 0) return;
    setBusy(true);
    const unconfirmed: string[] = [];
    // Sequential: each close is its own signed order; a failure does not stop the rest.
    try {
      for (let i = 0; i < positions.length; i += 1) {
        const p = positions[i];
        setCloseAllProgress({ completed: i, total: positions.length, symbol: p.symbol });
        try {
          await api.closePosition(token, p.id);
        } catch {
          unconfirmed.push(p.symbol);
        }
        setCloseAllProgress({ completed: i + 1, total: positions.length, symbol: p.symbol });
      }
      await Promise.allSettled([refreshWallet(), refreshPositions()]);
      if (unconfirmed.length) {
        const names = [...new Set(unconfirmed)];
        const listed = names.slice(0, 3).join(', ');
        const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
        pushToast(`Submitted ${positions.length - unconfirmed.length} of ${positions.length} close requests; could not confirm ${unconfirmed.length} (${listed}${more}). Check Positions and Open Orders before retrying.`, 'error');
      } else {
        pushToast(`Close orders submitted for ${positions.length} positions. Check Positions and Open Orders to confirm fills.`, 'success');
      }
    } finally {
      setBusy(false);
      setCloseAllProgress(null);
      setConfirmCloseAll(false);
    }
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
    setClosePct(1);
    setCloseType('market');
    setMarginAmt('');
  };

  const getCloseQuantity = (p: Position, pct: number): number | null => {
    const marketPrecision = precision(p.marketId);
    try {
      return closeQuantity(p.size, pct, marketPrecision.qty, pct < 1 ? marketPrecision.minSize : 0);
    } catch {
      return null;
    }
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
            <Button size="sm" variant="secondary" className="!border-red/20 !text-red hover:!bg-red/10" disabled={busy}
              onClick={() => setConfirmCloseAll(true)}>
              <X aria-hidden="true" size={13} />Close all
            </Button>
          </div>
        </div>
      )}
      <div className="hidden md:grid grid-cols-9 px-4 py-3 text-xs text-text-dim border-b border-border bg-surface">
        <span className="col-span-2">Market</span>
        <span className="border-l border-white/[0.055] pl-2">Side</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Size</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Entry</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Mark</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Liq</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">PnL</span>
        <span className="border-l border-white/[0.055] pl-2 text-right">Action</span>
      </div>
      {positions.map((p) => {
        const market = markets.find((item) => item.id === p.marketId);
        return <div key={p.id} className="border-b border-border last:border-0">
          {/* Mobile card */}
          <div className="md:hidden px-4 py-3 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <MarketIcon market={market} symbol={p.symbol} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{p.symbol}</p>
                  <p className="truncate text-xs text-text-muted">{market?.name ?? `${p.leverage}x · ${p.marginMode}`}</p>
                  {market && <p className="text-[10px] text-text-dim">{p.leverage}x · {p.marginMode}</p>}
                </div>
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
              {!recoveryOnly && <Button variant="ghost" size="sm" disabled={busy} onClick={() => openTpSl(p)}>TP/SL</Button>}
              {!recoveryOnly && p.marginMode === 'isolated' && <Button variant="ghost" size="sm" disabled={busy} aria-expanded={panel?.id === p.id && panel.kind === 'margin'} onClick={() => togglePanel(p, 'margin')}>Margin</Button>}
              <Button variant="secondary" size="sm" disabled={busy} className="!border-red/20 !text-red hover:!bg-red/10" aria-expanded={panel?.id === p.id && panel.kind === 'close'} onClick={() => togglePanel(p, 'close')}><X aria-hidden="true" size={13} />Close</Button>
            </div>
          </div>

          {/* Desktop row */}
          <div className="hidden md:grid grid-cols-9 gap-0 px-4 py-3.5 items-center hover:bg-surface-2/50">
            <div className="col-span-2 flex min-w-0 items-center gap-2.5">
              <MarketIcon market={market} symbol={p.symbol} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{p.symbol}</p>
                <p className="truncate text-xs text-text-muted">{market?.name ?? `${p.leverage}x · ${p.marginMode}`}</p>
                {market && <p className="text-[10px] text-text-dim">{p.leverage}x · {p.marginMode}</p>}
              </div>
            </div>
            <div className="border-l border-white/[0.045] pl-2"><Badge variant={p.side === 'long' ? 'green' : 'red'}>{p.side}</Badge></div>
            <span className="border-l border-white/[0.045] pl-2 text-right text-sm tabular-nums">{p.size.toFixed(precision(p.marketId).qty)}</span>
            <span className="border-l border-white/[0.045] pl-2 text-right text-sm tabular-nums text-text-muted">${fmtPrice(p.entryPrice, decimalsFor(p.marketId))}</span>
            <span className="border-l border-white/[0.045] pl-2 text-right text-sm tabular-nums">${fmtPrice(p.markPrice, decimalsFor(p.marketId))}</span>
            <span className="border-l border-white/[0.045] pl-2 text-right text-sm tabular-nums text-text-muted">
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
            <span className={clsx('border-l border-white/[0.045] pl-2 text-right text-sm tabular-nums font-medium', p.unrealizedPnl >= 0 ? 'text-green' : 'text-red')}>
              {p.unrealizedPnl >= 0 ? '+' : ''}${p.unrealizedPnl.toFixed(2)}
            </span>
            <div className="flex justify-end gap-1.5 flex-wrap border-l border-white/[0.045] pl-2">
              <SharePosition position={p} />
              {!recoveryOnly && <Button variant="ghost" size="sm" disabled={busy} onClick={() => openTpSl(p)}>TP/SL</Button>}
              {!recoveryOnly && p.marginMode === 'isolated' && <Button variant="ghost" size="sm" disabled={busy} aria-expanded={panel?.id === p.id && panel.kind === 'margin'} onClick={() => togglePanel(p, 'margin')}>Margin</Button>}
              <Button variant="secondary" size="sm" disabled={busy} className="!border-red/20 !text-red hover:!bg-red/10" aria-expanded={panel?.id === p.id && panel.kind === 'close'} onClick={() => togglePanel(p, 'close')}><X aria-hidden="true" size={13} />Close</Button>
            </div>
          </div>

          {panel?.id === p.id && panel.kind === 'close' && (
            <Dialog
              open
              onClose={() => { if (!busy) setPanel(null); }}
              title={`Close ${p.symbol}`}
              size="md"
              footer={(
                <Button
                  size="md"
                  variant="danger"
                  className="w-full"
                  loading={busy}
                  disabled={getCloseQuantity(p, closePct) == null || (closeType === 'limit' && !(Number(limitClose) > 0))}
                  onClick={() => void handleClose(p, closePct, closeType === 'limit' ? Number(limitClose) : undefined)}
                >
                  <X aria-hidden="true" size={15} />
                  {closeType === 'market' ? `Close ${closePct * 100}% at market` : `Place ${closePct * 100}% limit close`}
                </Button>
              )}
            >
              <p className="-mt-2 mb-3 text-xs text-text-muted">
                Reduce-only · {p.side} position · available {p.size.toFixed(precision(p.marketId).qty)} {p.symbol}
              </p>
              <div className="mt-4">
                <p className="mb-2 text-xs font-medium text-text-muted">Choose how much to close</p>
                <div role="group" aria-label="Position amount to close" className="grid grid-cols-4 gap-2">
                  {CLOSE_PERCENTAGES.map((pct) => {
                    const qty = getCloseQuantity(p, pct);
                    const selected = closePct === pct;
                    return (
                      <Button
                        key={pct}
                        size="sm"
                        variant={selected ? 'primary' : 'secondary'}
                        disabled={busy || qty == null}
                        aria-pressed={selected}
                        title={qty == null ? `Below the minimum close size of ${precision(p.marketId).minSize}` : undefined}
                        className="!h-11 flex-col gap-0.5 px-1.5 py-1"
                        onClick={() => setClosePct(pct)}
                      >
                        <span>{pct * 100}%</span>
                        <span className="text-[10px] font-normal opacity-70 tabular-nums">
                          {qty == null ? 'Too small' : qty.toFixed(precision(p.marketId).qty)}
                        </span>
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2.5">
                <div>
                  <p className="text-[11px] text-text-dim">Selected close</p>
                  <p className="mt-0.5 text-sm font-medium tabular-nums text-white">
                    {closePct * 100}% · {getCloseQuantity(p, closePct)?.toFixed(precision(p.marketId).qty) ?? '—'} {p.symbol}
                  </p>
                </div>
                {getCloseQuantity(p, closePct) != null && (
                  <p className="text-right text-[11px] text-text-muted">
                    Approx. notional at mark<br />
                    <span className="font-data text-xs tabular-nums text-white">
                      {fmtUsd((p.positionValue && p.size > 0 ? p.positionValue / p.size : p.markPrice) * (getCloseQuantity(p, closePct) ?? 0))}
                    </span>
                  </p>
                )}
              </div>

              <div role="group" aria-label="Close order type" className="mt-3 grid grid-cols-2 gap-1 rounded-[var(--radius-control)] border border-border bg-surface-2 p-1">
                {(['market', 'limit'] as const).map((type) => (
                  <button key={type} type="button" disabled={busy} aria-pressed={closeType === type} onClick={() => setCloseType(type)}
                    className={clsx('rounded-[calc(var(--radius-control)-4px)] px-3 py-2 text-xs font-medium capitalize transition-colors focus-ring disabled:opacity-40', closeType === type ? 'bg-white/[0.1] text-white' : 'text-text-muted hover:text-white')}>
                    {type === 'market' ? 'Market' : 'Limit'}
                  </button>
                ))}
              </div>

              {closeType === 'limit' && (
                <div className="mt-3">
                  <Input
                    label="Limit price"
                    hint="Reduce-only GTC order. It stays open until it fills or you cancel it."
                    type="number"
                    inputMode="decimal"
                    step={10 ** -decimalsFor(p.marketId)}
                    min="0"
                    placeholder={fmtPrice(p.markPrice, decimalsFor(p.marketId))}
                    suffix="pUSD"
                    value={limitClose}
                    disabled={busy}
                    onChange={(e) => setLimitClose(e.target.value)}
                  />
                </div>
              )}

              <p className="mt-3 text-[11px] leading-relaxed text-text-dim">
                {closeType === 'market'
                  ? 'Market close uses your slippage limit and may fill only part of the order. Any remaining position stays open.'
                  : 'A limit order is not an immediate close. Track it in Open Orders; any unfilled amount remains exposed.'}
              </p>
            </Dialog>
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
        </div>;
      })}
      <Dialog
        open={confirmCloseAll}
        onClose={() => !busy && setConfirmCloseAll(false)}
        title={`Close all ${positions.length} positions?`}
        size="md"
        footer={
          <DialogActions
            onCancel={() => setConfirmCloseAll(false)}
            onConfirm={() => void closeAll()}
            cancelLabel="Keep positions"
            confirmLabel={`Close ${positions.length} positions`}
            confirmVariant="danger"
            loading={busy}
          />
        }
      >
        {closeAllProgress ? (
          <div role="status" className="space-y-3">
            <p className="text-sm text-white">
              {closeAllProgress.completed >= closeAllProgress.total
                ? 'All close requests submitted'
                : `Submitting ${closeAllProgress.completed + 1} of ${closeAllProgress.total} · ${closeAllProgress.symbol}`}
            </p>
            <div role="progressbar" aria-label="Submitting close orders" aria-valuemin={0} aria-valuemax={closeAllProgress.total} aria-valuenow={closeAllProgress.completed} className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
              <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${(closeAllProgress.completed / closeAllProgress.total) * 100}%` }} />
            </div>
          </div>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-text-muted">
              PerpsX will submit one reduce-only market order for each open position. Orders use your slippage limit; execution may be partial or unfilled.
            </p>
            <ul className="mt-4 max-h-40 divide-y divide-border overflow-y-auto rounded-xl border border-border px-3">
              {positions.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <span className="font-medium text-white">{p.symbol} <span className="font-normal capitalize text-text-muted">{p.side}</span></span>
                  <span className="font-data tabular-nums text-text-muted">{p.size.toFixed(precision(p.marketId).qty)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-text-dim">
              Submitted orders are not confirmed fills. Check Positions and Open Orders before retrying any request that does not complete.
            </p>
          </>
        )}
      </Dialog>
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
