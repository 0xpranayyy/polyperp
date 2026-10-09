'use client';

import { Layers } from 'lucide-react';
import { useState } from 'react';
import clsx from 'clsx';
import type { Position } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { Button } from './ui/button';
import { Badge, EmptyState, Input } from '@/components/ui';
import { liqDistancePct, isNearLiquidation } from '@/lib/risk';
import { fmtPrice } from '@/lib/format-market';
import { usePriceDecimals } from '@/hooks/use-price-decimals';

export function PositionsTable({ positions, embedded = false }: { positions: Position[]; embedded?: boolean }) {
  const decimalsFor = usePriceDecimals();
  const { token, refreshWallet, refreshPositions } = useStore(useShallow((s) => ({ token: s.token, refreshWallet: s.refreshWallet, refreshPositions: s.refreshPositions })));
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
      pushToast('TP / SL attached to position', 'success');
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
      <EmptyState icon={Layers} title="No open positions yet" description="Filled orders appear here while you have exposure in a market." />
    );
  }

  const wrapperClass = embedded ? '' : 'border border-border rounded-[var(--radius-panel)] overflow-hidden';

  return (
    <div className={wrapperClass}>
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
                <p className="tabular-nums font-medium">{p.size.toFixed(4)}</p>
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
              <Button variant="ghost" size="sm" onClick={() => openTpSl(p)}>TP/SL</Button>
              <Button variant="ghost" size="sm" onClick={() => void partialClose(p, 0.5)}>50%</Button>
              <Button variant="secondary" size="sm" onClick={() => void handleClose(p.id)}>Close</Button>
            </div>
          </div>

          {/* Desktop row */}
          <div className="hidden md:grid grid-cols-9 gap-0 px-4 py-3.5 items-center hover:bg-surface-2/50">
            <div className="col-span-2">
              <p className="text-sm font-medium">{p.symbol}</p>
              <p className="text-xs text-text-muted">{p.leverage}x · {p.marginMode}</p>
            </div>
            <Badge variant={p.side === 'long' ? 'green' : 'red'}>{p.side}</Badge>
            <span className="text-right text-sm tabular-nums">{p.size.toFixed(4)}</span>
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
              <Button variant="ghost" size="sm" onClick={() => openTpSl(p)}>TP/SL</Button>
              <Button variant="ghost" size="sm" onClick={() => void partialClose(p, 0.5)}>50%</Button>
              <Button variant="secondary" size="sm" onClick={() => void handleClose(p.id)}>Close</Button>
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
