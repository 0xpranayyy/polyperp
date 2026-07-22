'use client';

import { useState } from 'react';
import clsx from 'clsx';
import type { Position } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { Button } from './ui/button';
import { Badge, Input } from './ui/card';
import { liqDistancePct, isNearLiquidation } from '@/lib/risk';

export function PositionsTable({ positions }: { positions: Position[] }) {
  const { token, refreshWallet, refreshPositions } = useStore();
  const [tpslFor, setTpslFor] = useState<string | null>(null);
  const [tp, setTp] = useState('');
  const [sl, setSl] = useState('');
  const [busy, setBusy] = useState(false);

  const handleClose = async (positionId: string) => {
    if (!token) return;
    try {
      await api.closePosition(token, positionId);
      await refreshWallet();
      await refreshPositions();
      pushToast('Position close submitted', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Close failed', 'error');
    }
  };

  const openTpSl = (p: Position) => {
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
      pushToast('TP/SL attached to position', 'success');
      setTpslFor(null);
      await refreshPositions();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'TP/SL failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const partialClose = async (p: Position, pct: number) => {
    if (!token) return;
    try {
      const side = p.side === 'long' ? 'sell' : 'buy';
      await api.placeOrder(token, {
        marketId: p.marketId,
        side,
        type: 'market',
        size: Number((p.size * pct).toFixed(6)),
        leverage: p.leverage,
        marginMode: p.marginMode,
        reduceOnly: true,
      });
      pushToast(`Closed ${(pct * 100).toFixed(0)}% of ${p.symbol}`, 'success');
      await refreshWallet();
      await refreshPositions();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Partial close failed', 'error');
    }
  };

  if (positions.length === 0) {
    return (
      <div className="text-center py-16 text-text-muted">
        <p className="text-sm">No open positions</p>
        <p className="text-xs mt-1 text-text-dim">Start trading to see positions here</p>
      </div>
    );
  }

  return (
    <div className="border border-border rounded-2xl overflow-hidden">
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
          <div className="grid grid-cols-2 md:grid-cols-9 gap-2 md:gap-0 px-4 py-3.5 items-center hover:bg-surface-2/50">
            <div className="col-span-2">
              <p className="text-sm font-medium">{p.symbol}</p>
              <p className="text-xs text-text-muted">{p.leverage}x · {p.marginMode}</p>
            </div>
            <Badge variant={p.side === 'long' ? 'green' : 'red'}>{p.side}</Badge>
            <span className="text-right text-sm tabular-nums">{p.size.toFixed(4)}</span>
            <span className="text-right text-sm tabular-nums text-text-muted">${p.entryPrice.toFixed(2)}</span>
            <span className="text-right text-sm tabular-nums">${p.markPrice.toFixed(2)}</span>
            <span className="text-right text-sm tabular-nums text-text-muted">
              {p.liquidationPrice > 0 ? (
                <>
                  ${p.liquidationPrice.toFixed(2)}
                  {(() => {
                    const d = liqDistancePct(p.markPrice, p.liquidationPrice, p.side);
                    if (d == null) return null;
                    const warn = isNearLiquidation(p.markPrice, p.liquidationPrice, p.side);
                    return (
                      <span className={clsx('block text-[10px]', warn ? 'text-red' : 'text-text-dim')}>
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
            <div className="col-span-2 md:col-span-1 flex md:justify-end gap-1.5 flex-wrap">
              <Button variant="ghost" size="sm" onClick={() => openTpSl(p)}>
                TP/SL
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void partialClose(p, 0.5)}>
                50%
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void handleClose(p.id)}>
                Close
              </Button>
            </div>
          </div>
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
