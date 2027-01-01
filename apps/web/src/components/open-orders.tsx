'use client';

import { ListOrdered, RefreshCw } from 'lucide-react';
import { Dialog, EmptyState, Input } from '@/components/ui';
import { useEffect, useState, useCallback } from 'react';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { EMPTY_OPEN_ORDERS, refreshOpenOrders, useOpenOrdersStore } from '@/lib/open-orders';
import { useAutoCancelState } from './auto-cancel-guard';
import { Button } from './ui/button';
import { ConnectPrompt } from './connect-prompt';
import { fmtPrice } from '@/lib/format-market';
import { useMarketPrecision, usePriceDecimals } from '@/hooks/use-price-decimals';
import { MarketIcon } from '@/components/market-icon';
import type { Order } from '@polyperp/shared';
import { validatePositionTpSlEdit, isEditablePositionTpSl, isSameProtectiveOrder } from '@/lib/tpsl-edit';

export function OpenOrdersPanel({ marketId }: { marketId?: string }) {
  const decimalsFor = usePriceDecimals();
  const precisionFor = useMarketPrecision();
  const { token, refreshWallet, refreshPositions, pendingOrders } = useStore(useShallow((s) => ({ token: s.token, refreshWallet: s.refreshWallet, refreshPositions: s.refreshPositions, pendingOrders: s.pendingOrders })));
  const markets = useStore((s) => s.markets);
  const accountKey = token?.toLowerCase() ?? null;
  const allOrders = useOpenOrdersStore((s) => s.accountKey === accountKey ? s.orders : EMPTY_OPEN_ORDERS);
  const status = useOpenOrdersStore((s) => s.accountKey === accountKey ? s.status : token ? 'loading' : 'idle');
  const error = useOpenOrdersStore((s) => s.accountKey === accountKey ? s.error : null);
  const loadedAt = useOpenOrdersStore((s) => s.accountKey === accountKey ? s.at : 0);
  const autoCancelArmed = useAutoCancelState((s) => s.armed);
  const orders = marketId ? allOrders.filter((o) => o.marketId === marketId) : allOrders;
  const [cancellingAll, setCancellingAll] = useState(false);
  const [editingProtectiveOrder, setEditingProtectiveOrder] = useState<Order | null>(null);
  const [editTriggerPrice, setEditTriggerPrice] = useState('');
  const [editingBusy, setEditingBusy] = useState(false);

  // Shared with the chart; the trade page owns the 20s poll (lib/open-orders.ts).
  const load = useCallback(() => refreshOpenOrders(token, true), [token]);

  const visiblePending = (marketId
    ? pendingOrders.filter((o) => o.marketId === marketId)
    : pendingOrders
  ).filter((p) => !orders.some((o) => o.clientOrderId && o.clientOrderId === p.clientOrderId));

  const displayOrders = [...visiblePending, ...orders];

  useEffect(() => { load(); }, [load]);

  const handleCancelAll = useCallback(async () => {
    if (!token || orders.length === 0) return;
    if (!window.confirm(`Cancel all ${orders.length} open order${orders.length === 1 ? '' : 's'}?`)) return;
    setCancellingAll(true);
    try {
      await api.cancelAllOrders(token, marketId);
      pushToast('Cancel all submitted', 'success');
      await load();
      await refreshWallet();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Cancel all failed', 'error');
    } finally {
      setCancellingAll(false);
    }
  }, [token, marketId, orders.length, load, refreshWallet]);

  useEffect(() => {
    const onOrders = () => { void load(); };
    window.addEventListener('perpsx:orders', onOrders);
    return () => {
      window.removeEventListener('perpsx:orders', onOrders);
    };
  }, [load]);

  useEffect(() => {
    const onCancelAll = () => { void handleCancelAll(); };
    window.addEventListener('perpsx:cancel-all', onCancelAll);
    return () => window.removeEventListener('perpsx:cancel-all', onCancelAll);
  }, [handleCancelAll]);

  const handleCancel = async (orderId: string) => {
    if (!token) return;
    try {
      await api.cancelOrder(token, orderId);
      await load();
      await refreshWallet();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Cancel failed', 'error');
    }
  };

  const submitProtectiveEdit = async () => {
    const expected = editingProtectiveOrder;
    if (!token || !expected || editingBusy) return;
    const triggerPrice = Number(editTriggerPrice);
    const market = markets.find((item) => item.id === expected.marketId);
    if (!market) { pushToast('Market rules are unavailable; protective order was not changed.', 'error'); return; }
    setEditingBusy(true);
    let oldOrderCancelled = false;
    try {
      const [freshOrders, freshPositions] = await Promise.all([api.getOpenOrders(token), api.getPositions(token)]);
      const freshOrder = freshOrders.find((order) => order.id === expected.id);
      if (!isSameProtectiveOrder(freshOrder, expected) || !freshOrder || !isEditablePositionTpSl(freshOrder)) {
        throw new Error('This protective order changed or is no longer open. Refresh and review it before editing.');
      }
      const position = freshPositions.find((item) => item.marketId === expected.marketId);
      const validation = validatePositionTpSlEdit(freshOrder, position, triggerPrice, market.tickSize);
      if (validation) throw new Error(validation);

      await api.prepareProtectiveEdit();
      await api.cancelOrder(token, expected.id);
      oldOrderCancelled = true;
      const afterCancelOrders = await api.getOpenOrders(token);
      if (afterCancelOrders.some((order) => order.id === expected.id && ['open', 'partial', 'pending'].includes(order.status))) {
        throw new Error('Polymarket has not confirmed this order is gone yet. No replacement was sent. Refresh Open Orders before trying again.');
      }

      const latestPositions = await api.getPositions(token);
      const latestPosition = latestPositions.find((item) => item.marketId === expected.marketId);
      const latestValidation = validatePositionTpSlEdit(freshOrder, latestPosition, triggerPrice, market.tickSize);
      if (latestValidation) throw new Error(latestValidation);

      const result = await api.placePositionTpSl(token, {
        marketId: expected.marketId,
        ...(expected.tpsl!.kind === 'tp' ? { takeProfitPrice: triggerPrice } : { stopLossPrice: triggerPrice }),
      });
      const created = expected.tpsl!.kind === 'tp' ? result.tpSl.takeProfit : result.tpSl.stopLoss;
      if (!created) throw new Error('Polymarket did not acknowledge the replacement protective order.');
      const confirmedOrders = await api.getOpenOrders(token);
      const tickTolerance = market.tickSize / 2;
      const isConfirmed = confirmedOrders.some((order) => order.marketId === expected.marketId
        && order.status === 'open'
        && order.tpsl?.scope === 'position'
        && order.tpsl.kind === expected.tpsl!.kind
        && Math.abs(order.tpsl.triggerPrice - triggerPrice) < tickTolerance);
      if (!isConfirmed) throw new Error('Replacement was acknowledged but is not yet present in Polymarket open orders; status remains unconfirmed.');
      setEditingProtectiveOrder(null);
      await Promise.allSettled([load(), refreshWallet(), refreshPositions()]);
      pushToast(`${expected.tpsl!.kind === 'tp' ? 'Take-profit' : 'Stop-loss'} replacement acknowledged by Polymarket.`, 'success');
    } catch (error) {
      await Promise.allSettled([load(), refreshPositions()]);
      const detail = error instanceof Error ? error.message : 'Unknown error';
      pushToast(oldOrderCancelled
        ? `Old protection was cancelled, but replacement is not confirmed. Position may be unprotected. Check Open Orders and position status. ${detail}`
        : detail, 'error');
    } finally {
      setEditingBusy(false);
    }
  };

  if (!token) {
    return (
      <div className="px-4 py-10 text-center">
        <ConnectPrompt />
      </div>
    );
  }

  if (status === 'loading' && displayOrders.length === 0) {
    return <div className="px-4 py-8 text-center text-sm text-text-muted" role="status">Loading open orders from Polymarket…</div>;
  }

  if (status === 'error' && displayOrders.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
        <p className="text-sm text-red-300" role="alert">{error ?? 'Could not confirm your open orders.'}</p>
        <Button variant="secondary" size="sm" onClick={() => void load()}><RefreshCw size={14} className="mr-2" />Retry</Button>
        <p className="max-w-lg text-xs text-text-dim">If you recently submitted an order, check its status on Polymarket before submitting it again.</p>
      </div>
    );
  }

  if (status === 'success' && displayOrders.length === 0) {
    return (
      <div>
        <div className="flex items-center justify-between border-b border-border px-4 py-2">
          <span className="text-xs text-text-dim">Synced with Polymarket{loadedAt ? ` · ${new Date(loadedAt).toLocaleTimeString()}` : ''}</span>
          <Button variant="ghost" size="sm" onClick={() => void load()}><RefreshCw size={14} className="mr-2" />Refresh</Button>
        </div>
        <EmptyState icon={ListOrdered} title="No open orders" description="Resting orders appear here until they fill or are cancelled. Completed orders are in Order History." />
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between px-4 py-2 border-b border-border">
        <div className="flex min-w-0 items-center gap-3 text-xs text-text-dim">
          <span>{displayOrders.length} open{autoCancelArmed && <span className="ml-2 text-green/80" title="Open orders are cancelled about a minute after PerpsX disconnects">· Auto-cancel on</span>}</span>
          {status === 'loading' && <span role="status">Refreshing…</span>}
          {status === 'error' && <span className="truncate text-amber-300" title={error ?? undefined}>Refresh failed; showing last confirmed snapshot</span>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => void load()} aria-label="Refresh open orders"><RefreshCw size={14} /></Button>
          <Button variant="ghost" size="sm" disabled={cancellingAll || orders.length === 0} onClick={() => void handleCancelAll()}>
            {cancellingAll ? 'Cancelling…' : 'Cancel all'}
          </Button>
        </div>
      </div>
      <div className="divide-y divide-border">
        {displayOrders.map((o) => {
          const market = markets.find((item) => item.id === o.marketId);
          return <div key={o.id} className="px-4 py-3 hover:bg-surface-2/50">
            <div className="mb-2 flex min-w-0 items-center gap-2.5">
              <MarketIcon market={market} symbol={market ? undefined : `Instrument ${o.marketId}`} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{market?.symbol ?? `Instrument ${o.marketId}`}</p>
                {market?.name && <p className="truncate text-xs text-text-muted">{market.name}</p>}
              </div>
            </div>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={clsx('text-xs font-medium', o.side === 'buy' ? 'text-green' : 'text-red')}>
                    {o.side === 'buy' ? 'Buy' : 'Sell'}
                  </span>
                  {o.tpsl ? (
                    <span className={clsx('text-xs font-medium', o.tpsl.kind === 'tp' ? 'text-green' : 'text-amber-400')}>
                      {o.tpsl.kind === 'tp' ? 'Take profit' : 'Stop loss'}{o.tpsl.scope === 'position' ? ' · whole position' : ''}
                    </span>
                  ) : (
                    <>
                      <span className="text-xs text-text-muted capitalize">{o.type}</span>
                      <span className="text-xs text-text-dim">{o.timeInForce}</span>
                    </>
                  )}
                  {o.status === 'pending' && (
                    <span className="text-xs text-amber-400">Pending</span>
                  )}
                  {o.status === 'partial' && (
                    <span className="text-xs text-amber-300">Partially filled</span>
                  )}
                  {o.status === 'open' && (
                    <span className="text-xs text-text-dim">Open</span>
                  )}
                  {o.status === 'unknown' && (
                    <span className="text-xs text-amber-400" title={`Polymarket returned status ${o.venueStatus ?? 'unknown'}. Check the exchange before acting.`}>
                      Status update needed{o.venueStatus ? ` · ${o.venueStatus.replaceAll('_', ' ')}` : ''}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs tabular-nums">
                  {o.tpsl
                    ? <span>Triggers at ${fmtPrice(o.tpsl.triggerPrice, decimalsFor(o.marketId))}</span>
                    : <span>${fmtPrice(o.price, decimalsFor(o.marketId))}</span>}
                  <span className="text-text-muted">
                    {o.filledSize.toFixed(precisionFor(o.marketId).qty)}/{o.size.toFixed(precisionFor(o.marketId).qty)} filled
                    {' · '}{Math.max(0, o.size - o.filledSize).toFixed(precisionFor(o.marketId).qty)} remaining
                  </span>
                </div>
              </div>
              {o.status !== 'pending' && <div className="flex shrink-0 items-center gap-1">
                {isEditablePositionTpSl(o) && <Button variant="ghost" size="sm" onClick={() => { setEditingProtectiveOrder(o); setEditTriggerPrice(String(o.tpsl!.triggerPrice)); }}>Edit</Button>}
                <Button variant="ghost" size="sm" onClick={() => void handleCancel(o.id)}>Cancel</Button>
              </div>}
            </div>
          </div>;
        })}
      </div>
      <Dialog
        open={Boolean(editingProtectiveOrder)}
        onClose={() => { if (!editingBusy) setEditingProtectiveOrder(null); }}
        title={`Edit ${editingProtectiveOrder?.tpsl?.kind === 'tp' ? 'take-profit' : 'stop-loss'}`}
        size="sm"
        footer={<div className="flex gap-2"><Button variant="secondary" className="flex-1" disabled={editingBusy} onClick={() => setEditingProtectiveOrder(null)}>Keep current order</Button><Button variant="danger" className="flex-1" loading={editingBusy} onClick={() => void submitProtectiveEdit()}>Cancel & replace</Button></div>}
      >
        {editingProtectiveOrder && <div className="space-y-3">
          <div className="rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs">
            <div className="flex justify-between gap-3"><span className="text-text-muted">Market</span><span>{markets.find((m) => m.id === editingProtectiveOrder.marketId)?.symbol ?? editingProtectiveOrder.marketId}</span></div>
            <div className="mt-1 flex justify-between gap-3"><span className="text-text-muted">Trigger</span><span>${fmtPrice(editingProtectiveOrder.tpsl!.triggerPrice, decimalsFor(editingProtectiveOrder.marketId))}</span></div>
            <div className="mt-1 flex justify-between gap-3"><span className="text-text-muted">Scope</span><span>Whole position · reduce-only</span></div>
          </div>
          <Input label="New trigger price" type="number" inputMode="decimal" min="0" step={10 ** -decimalsFor(editingProtectiveOrder.marketId)} suffix="pUSD" value={editTriggerPrice} disabled={editingBusy} onChange={(event) => setEditTriggerPrice(event.target.value)} />
          <p className="text-xs leading-relaxed text-amber-200/90">Polymarket does not provide atomic amend for this order. After you confirm, PerpsX cancels the current trigger and verifies its removal before creating the replacement. There may be a short period without protection. If replacement fails, the dialog will report that clearly.</p>
        </div>}
      </Dialog>
    </div>
  );
}
