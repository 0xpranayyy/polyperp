'use client';

import { ListOrdered } from 'lucide-react';
import { EmptyState } from '@/components/ui';
import { useEffect, useState, useCallback } from 'react';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { refreshOpenOrders, useOpenOrdersStore } from '@/lib/open-orders';
import { useAutoCancelState } from './auto-cancel-guard';
import { Button } from './ui/button';
import { ConnectPrompt } from './connect-prompt';
import { fmtPrice } from '@/lib/format-market';
import { usePriceDecimals } from '@/hooks/use-price-decimals';

export function OpenOrdersPanel({ marketId }: { marketId?: string }) {
  const decimalsFor = usePriceDecimals();
  const { token, refreshWallet, pendingOrders } = useStore(useShallow((s) => ({ token: s.token, refreshWallet: s.refreshWallet, pendingOrders: s.pendingOrders })));
  const allOrders = useOpenOrdersStore((s) => s.orders);
  const autoCancelArmed = useAutoCancelState((s) => s.armed);
  const orders = marketId ? allOrders.filter((o) => o.marketId === marketId) : allOrders;
  const [cancellingAll, setCancellingAll] = useState(false);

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

  if (!token) {
    return (
      <div className="px-4 py-10 text-center">
        <ConnectPrompt />
      </div>
    );
  }

  if (displayOrders.length === 0) {
    return (
<EmptyState icon={ListOrdered} title="No open orders yet" description="Resting orders will appear here until they fill or are cancelled." />
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between px-4 py-2 border-b border-border">
        <span className="text-xs text-text-dim">{displayOrders.length} open{autoCancelArmed && <span className="ml-2 text-green/80" title="Open orders are cancelled about a minute after PerpsX disconnects">· Auto-cancel on</span>}</span>
        <Button variant="ghost" size="sm" disabled={cancellingAll || orders.length === 0} onClick={() => void handleCancelAll()}>
          {cancellingAll ? 'Cancelling…' : 'Cancel all'}
        </Button>
      </div>
      <div className="divide-y divide-border">
        {displayOrders.map((o) => (
          <div key={o.id} className="px-4 py-3 hover:bg-surface-2/50">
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
                  {o.status === 'unknown' && (
                    <span className="text-xs text-amber-400" title="Polymarket returned a status PerpsX does not recognize. Check the exchange before acting.">Status update needed</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs tabular-nums">
                  {o.tpsl
                    ? <span>Triggers at ${fmtPrice(o.tpsl.triggerPrice, decimalsFor(o.marketId))}</span>
                    : <span>${fmtPrice(o.price, decimalsFor(o.marketId))}</span>}
                  <span className="text-text-muted">{o.filledSize}/{o.size}</span>
                </div>
              </div>
              {o.status !== 'pending' && (
                <Button variant="ghost" size="sm" className="shrink-0" onClick={() => void handleCancel(o.id)}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
