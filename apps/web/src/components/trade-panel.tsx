'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useAccount } from 'wagmi';
import type { Market, TimeInForce } from '@polyperp/shared';
import { calcInitialMargin, calcLiquidationPrice } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { useTradingSession } from '@/hooks/use-trading-session';
import { getAccountRole } from '@/lib/accounts';
import { getFeatureFlags } from '@/lib/feature-flags';
import { Button } from './ui/button';
import { Card, Input, Tabs } from './ui/card';
import { WalletConnectButton } from './wallet-connect-button';

export function TradePanel({ market }: { market: Market }) {
  const { isConnected, address } = useAccount();
  const { token, wallet, refreshWallet, refreshPositions, refreshFills } = useStore();
  const { canTrade, expired, nearExpiry, renewing, renew } = useTradingSession();
  const role = getAccountRole(address);
  const flags = getFeatureFlags();
  const viewerBlocked = role === 'viewer';
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [leverage, setLeverage] = useState(5);
  const [marginMode, setMarginMode] = useState<'isolated' | 'cross'>('isolated');
  const [timeInForce, setTimeInForce] = useState<TimeInForce>('GTC');
  const [postOnly, setPostOnly] = useState(false);
  const [reduceOnly, setReduceOnly] = useState(false);
  const [size, setSize] = useState('');
  const [price, setPrice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastFill, setLastFill] = useState<string | null>(null);
  const [confirmOrders, setConfirmOrders] = useState(true);
  const [useTpSl, setUseTpSl] = useState(false);
  const [takeProfitPrice, setTakeProfitPrice] = useState('');
  const [stopLossPrice, setStopLossPrice] = useState('');

  useEffect(() => {
    if (!token) return;
    api.getSettings(token).then((s) => {
      setConfirmOrders(s.trading.confirmOrders);
      setLeverage(s.defaultLeverage);
      setMarginMode(s.defaultMarginMode);
    });
  }, [token]);

  const sizeNum = parseFloat(size) || 0;
  const priceNum = orderType === 'limit' ? parseFloat(price) || market.markPrice : market.markPrice;
  const notional = sizeNum * priceNum;
  const margin = calcInitialMargin(notional, leverage);
  const positionSide = side === 'buy' ? 'long' : 'short';
  const liqPrice = sizeNum > 0
    ? calcLiquidationPrice(positionSide, priceNum, leverage, market.maintenanceMarginPct)
    : 0;

  const handleSubmit = async () => {
    if (!isConnected || !token) { setError('Connect wallet to trade'); return; }
    if (viewerBlocked) { setError('Account role is Viewer — switch to Trader in Settings'); return; }
    if (!canTrade) { setError('Session expired — renew to trade'); return; }
    if (sizeNum <= 0) { setError('Enter a valid size'); return; }

    if (confirmOrders) {
      const tpSl = useTpSl && (takeProfitPrice || stopLossPrice)
        ? `\nTP: ${takeProfitPrice || '—'} · SL: ${stopLossPrice || '—'}`
        : '';
      const summary = `${side === 'buy' ? 'Long' : 'Short'} ${sizeNum} ${market.symbol} @ ${orderType === 'limit' ? `$${priceNum}` : 'market'} (${leverage}x)${tpSl}`;
      if (!window.confirm(`Confirm order:\n${summary}`)) return;
    }

    setLoading(true);
    setError('');
    setLastFill(null);
    try {
      const orderReq = {
        marketId: market.id,
        side,
        type: orderType,
        price: orderType === 'limit' ? priceNum : undefined,
        size: sizeNum,
        leverage,
        marginMode,
        timeInForce,
        postOnly: orderType === 'limit' && postOnly,
        reduceOnly,
        ...(useTpSl && takeProfitPrice ? { takeProfitPrice: parseFloat(takeProfitPrice) } : {}),
        ...(useTpSl && stopLossPrice ? { stopLossPrice: parseFloat(stopLossPrice) } : {}),
      } as const;

      const result = await api.placeOrder(token, orderReq);
      setLastFill(result.message ?? `Order ${result.order.status}`);
      setSize('');
      await refreshWallet();
      await refreshPositions();
      await refreshFills();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Order failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Button variant={side === 'buy' ? 'long' : 'ghost'} className={clsx('flex-1', side === 'buy' && 'ring-1 ring-green/50')} onClick={() => setSide('buy')}>Long</Button>
        <Button variant={side === 'sell' ? 'short' : 'ghost'} className={clsx('flex-1', side === 'sell' && 'ring-1 ring-red/50')} onClick={() => setSide('sell')}>Short</Button>
      </div>

      <Tabs tabs={[{ id: 'market', label: 'Market' }, { id: 'limit', label: 'Limit' }]} active={orderType} onChange={(id) => setOrderType(id as 'market' | 'limit')} />

      <div>
        <div className="flex justify-between text-xs text-text-muted mb-2">
          <span>Leverage</span>
          <span className="text-white font-medium">{leverage}x</span>
        </div>
        <input type="range" min={1} max={market.maxLeverage} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))} className="w-full" />
      </div>

      <Tabs tabs={[{ id: 'isolated', label: 'Isolated' }, { id: 'cross', label: 'Cross' }]} active={marginMode} onChange={(id) => setMarginMode(id as 'isolated' | 'cross')} />

      {orderType === 'limit' && (
        <>
          <Input label="Limit Price" type="number" placeholder={market.markPrice.toFixed(2)} value={price} onChange={(e) => setPrice(e.target.value)} />
          <Tabs tabs={[{ id: 'GTC', label: 'GTC' }, { id: 'IOC', label: 'IOC' }, { id: 'FOK', label: 'FOK' }]} active={timeInForce} onChange={(id) => setTimeInForce(id as TimeInForce)} />
          <label className="flex items-center gap-2 text-xs text-text-muted cursor-pointer">
            <input type="checkbox" checked={postOnly} onChange={(e) => setPostOnly(e.target.checked)} className="rounded" />
            Post Only (maker)
          </label>
        </>
      )}

      <label className="flex items-center gap-2 text-xs text-text-muted cursor-pointer">
        <input type="checkbox" checked={reduceOnly} onChange={(e) => setReduceOnly(e.target.checked)} className="rounded" />
        Reduce only
      </label>

      <label className="flex items-center gap-2 text-xs text-text-muted cursor-pointer">
        <input type="checkbox" checked={useTpSl} onChange={(e) => setUseTpSl(e.target.checked)} className="rounded" />
        Attach TP / SL
      </label>
      {useTpSl && (
        <div className="grid grid-cols-2 gap-2">
          <Input label="Take profit" type="number" placeholder="Trigger price" value={takeProfitPrice} onChange={(e) => setTakeProfitPrice(e.target.value)} />
          <Input label="Stop loss" type="number" placeholder="Trigger price" value={stopLossPrice} onChange={(e) => setStopLossPrice(e.target.value)} />
        </div>
      )}

      <Input label="Size" type="number" placeholder={`Min ${market.minOrderSize}`} value={size} onChange={(e) => setSize(e.target.value)} />
      {flags.advancedOrders && wallet && wallet.availableBalance > 0 && (
        <div className="flex gap-1.5">
          {[0.25, 0.5, 0.75, 1].map((pct) => (
            <button
              key={pct}
              type="button"
              className="flex-1 text-[10px] py-1 rounded-lg border border-border text-text-dim hover:text-white hover:border-border-hover"
              onClick={() => {
                const notionalBudget = wallet.availableBalance * leverage * pct;
                const qty = notionalBudget / Math.max(priceNum, 1e-8);
                const decimals = market.quantityDecimals ?? 4;
                setSize(qty.toFixed(decimals));
              }}
            >
              {pct === 1 ? 'Max' : `${pct * 100}%`}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-2 py-2 border-t border-border text-xs">
        <Row label="Index Price" value={`$${market.indexPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
        <Row label="Mark Price" value={`$${market.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
        <Row label="Notional" value={`$${notional.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
        <Row label="Margin Required" value={`$${margin.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
        <Row label="Est. Liq. Price" value={liqPrice > 0 ? `$${liqPrice.toFixed(2)}` : '—'} warn />
        <Row label="Funding / 8h" value={`${(market.fundingRate * 100).toFixed(4)}%`} negative={market.fundingRate > 0} positive={market.fundingRate < 0} />
        {market.takerDelayMs > 0 && <Row label="Taker Delay" value={`${market.takerDelayMs}ms`} />}
      </div>

      {error && <p className="text-xs text-red">{error}</p>}
      {lastFill && <p className="text-xs text-green">{lastFill}</p>}

      {!isConnected ? (
        <div className="space-y-2">
          <WalletConnectButton />
          <p className="text-xs text-text-dim text-center">Connect wallet to trade on Polymarket mainnet</p>
        </div>
      ) : viewerBlocked ? (
        <div className="space-y-2">
          <p className="text-xs text-amber-400 text-center">Viewer role — trading disabled. Change role in Settings → Accounts.</p>
          <Button variant="secondary" size="lg" className="w-full" onClick={() => { window.location.href = '/settings'; }}>
            Open settings
          </Button>
        </div>
      ) : expired || !canTrade ? (
        <div className="space-y-2">
          <p className="text-xs text-amber-400 text-center">Perps session expired. Renew to place orders.</p>
          <Button variant="secondary" size="lg" className="w-full" disabled={renewing} onClick={() => void renew()}>
            {renewing ? 'Renewing…' : 'Renew session'}
          </Button>
        </div>
      ) : (
        <>
          {nearExpiry && (
            <button
              type="button"
              onClick={() => void renew()}
              disabled={renewing}
              className="text-[10px] text-amber-400 text-center w-full hover:underline disabled:opacity-50"
            >
              {renewing ? 'Renewing session…' : 'Session expiring soon — renew now'}
            </button>
          )}
          <Button variant={side === 'buy' ? 'primary' : 'danger'} size="lg" className="w-full" disabled={loading || !token || !canTrade} onClick={handleSubmit}>
            {loading ? 'Submitting…' : `${side === 'buy' ? 'Long' : 'Short'} ${market.symbol}`}
          </Button>
        </>
      )}
    </Card>
  );
}

function Row({ label, value, warn, positive, negative }: { label: string; value: string; warn?: boolean; positive?: boolean; negative?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-text-muted">{label}</span>
      <span className={clsx('tabular-nums font-medium', warn && 'text-red', positive && 'text-green', negative && 'text-red', !warn && !positive && !negative && 'text-white')}>{value}</span>
    </div>
  );
}
