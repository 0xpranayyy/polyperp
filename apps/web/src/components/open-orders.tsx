'use client';

import { useEffect, useState, useCallback } from 'react';
import clsx from 'clsx';
import type { Order } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { Button } from './ui/button';

export function OpenOrdersPanel({ marketId }: { marketId?: string }) {
  const { token, refreshWallet } = useStore();
  const [orders, setOrders] = useState<Order[]>([]);
  const [cancellingAll, setCancellingAll] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    const all = await api.getOpenOrders(token);
    setOrders(marketId ? all.filter((o) => o.marketId === marketId) : all);
  }, [token, marketId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const interval = setInterval(load, 3000);
    return () => clearInterval(interval);
  }, [load]);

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

  const handleCancelAll = async () => {
    if (!token || orders.length === 0) return;
    if (!window.confirm(`Cancel all ${orders.length} open order${orders.length === 1 ? '' : 's'}?`)) return;
    setCancellingAll(true);
    try {
      await api.cancelAllOrders(token, marketId);
      pushToast('Cancel-all submitted', 'success');
      await load();
      await refreshWallet();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Cancel all failed', 'error');
    } finally {
      setCancellingAll(false);
    }
  };

  if (!token) return null;

  if (orders.length === 0) {
    return (
      <div className="px-4 py-6 text-center text-xs text-text-muted">
        No open orders
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between px-4 py-2 border-b border-border">
        <span className="text-[10px] uppercase tracking-wider text-text-dim">{orders.length} open</span>
        <Button variant="ghost" size="sm" disabled={cancellingAll} onClick={() => void handleCancelAll()}>
          {cancellingAll ? 'Cancelling…' : 'Cancel all'}
        </Button>
      </div>
      <div className="divide-y divide-border">
        {orders.map((o) => (
          <div key={o.id} className="flex items-center justify-between px-4 py-2.5 text-xs hover:bg-surface-2/50">
            <div className="flex items-center gap-3">
              <span className={clsx('font-medium uppercase', o.side === 'buy' ? 'text-green' : 'text-red')}>
                {o.side}
              </span>
              <span className="text-text-muted">{o.type}</span>
              <span className="tabular-nums">${o.price.toFixed(2)}</span>
              <span className="tabular-nums text-text-muted">{o.filledSize}/{o.size}</span>
              <span className="text-text-dim">{o.timeInForce}</span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void handleCancel(o.id)}>
              Cancel
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
