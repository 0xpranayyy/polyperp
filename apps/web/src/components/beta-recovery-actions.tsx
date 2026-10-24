'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import type { Order } from '@polyperp/shared';
import { Button, Card } from '@/components/ui';
import { pushToast } from '@/lib/toast-store';

export function BetaRecoveryActions() {
  const token = useStore((s) => s.token);
  const [orders, setOrders] = useState<Order[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!token) return;
    try { setOrders(await api.getOpenOrders(token)); setError(''); }
    catch { setError('Open orders could not be loaded. Refresh the page or open Polymarket directly.'); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  const cancelAll = async () => {
    if (!token) return;
    setBusy(true);
    try { await api.cancelAllOrders(token); await load(); pushToast('Cancel requests sent. Confirm the final status in Open Orders.', 'success'); }
    catch (e) { pushToast(e instanceof Error ? e.message : 'Could not cancel open orders', 'error'); }
    finally { setBusy(false); }
  };
  return <Card className="space-y-3">
    <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Open orders</h2><p className="mt-1 text-xs text-text-muted">Cancel orders that could increase exposure. Confirm cancellation in the list.</p></div><Button size="sm" variant="ghost" onClick={() => void load()}><RefreshCw size={13} aria-hidden="true" />Refresh</Button></div>
    {error && <p role="alert" className="text-xs text-amber-200">{error}</p>}
    {!error && orders.length === 0 && <p className="text-xs text-text-dim">No open orders found.</p>}
    {orders.length > 0 && <><ul className="divide-y divide-border">{orders.slice(0, 20).map((order) => <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"><span className="min-w-0"><strong className="font-medium">{order.side.toUpperCase()} {order.size} · {order.marketId}</strong><span className="ml-2 text-text-dim">{order.status} · {order.reduceOnly ? 'reduce only' : 'may add exposure'}</span></span><Button size="sm" variant="ghost" disabled={busy} onClick={async () => { if (!token) return; setBusy(true); try { await api.cancelOrder(token, order.id); await load(); } catch (e) { pushToast(e instanceof Error ? e.message : 'Could not cancel order', 'error'); } finally { setBusy(false); } }}><X size={13} aria-hidden="true" />Cancel</Button></li>)}</ul><Button size="sm" variant="secondary" disabled={busy} onClick={() => void cancelAll()}>{busy ? 'Sending…' : 'Cancel all open orders'}</Button></>}
  </Card>;
}
