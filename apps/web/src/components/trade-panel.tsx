'use client';

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { Market, TimeInForce } from '@polyperp/shared';
import { calcInitialMargin, calcLiquidationPrice, estimateOrderPoints } from '@polyperp/shared';
import Link from 'next/link';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { useRewardsStore } from '@/lib/rewards-client';
import { api } from '@/lib/api';
import { estimateOrderCosts } from '@/lib/polymarket/order-costs';
import { useTradingSession } from '@/hooks/use-trading-session';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { getAccountRole } from '@/lib/accounts';
import { getFeatureFlags } from '@/lib/feature-flags';
import { fmtFundingRate, fmtPrice } from '@/lib/format-market';
import { DEFAULT_SLIPPAGE_PCT, SLIPPAGE_PRESETS } from '@/lib/trading-tools';
import { worstMarketPrice } from '@/lib/polymarket/orders';
import { Button } from './ui/button';
import { Card, Input, Tabs } from '@/components/ui';
import { Dialog, DialogActions } from './ui/dialog';
import { WalletConnectButton } from './wallet-connect-button';
import { RiskSizer } from './risk-sizer';
import { registerTradeActions, unregisterTradeActions } from '@/lib/trade-actions';
import { normalizeTradingError } from '@/lib/trading-errors';
import { approveBuilderFee, formatFeeRate, useBuilderFee } from '@/lib/polymarket/builder-fee';
import { getActiveSession } from '@/lib/polymarket/session';
import { requiresSessionRecovery } from '@/lib/polymarket/session-errors';
import { TradingSessionsSettings } from '@/components/trading-sessions-settings';

type AmountMode = 'usd' | 'size';

function qtyDecimals(market: Market) {
  return market.quantityDecimals ?? 4;
}

function sizeFromUsd(usd: number, price: number, market: Market) {
  if (price <= 0 || usd <= 0) return '';
  const raw = usd / price;
  const min = market.minOrderSize;
  const sized = raw < min && usd > 0 ? min : raw;
  return sized.toFixed(qtyDecimals(market));
}

export function TradePanel({
  market,
  compact,
  onSwitchBottomPanel,
  actionsEnabled = true,
  variant = 'panel',
  defaultSide = 'buy',
  onPlaced,
}: {
  market: Market;
  compact?: boolean;
  onSwitchBottomPanel?: (panel: 'orders' | 'positions' | 'fills') => void;
  actionsEnabled?: boolean;
  /**
   * `sheet` drops the panel's own card chrome and header (the phone sheet
   * supplies both) and pins the order summary and the submit button to the
   * bottom of the scrolling sheet, so the notional, margin and liquidation
   * price stay on screen while the form above them is filled in.
   */
  variant?: 'panel' | 'sheet';
  /** Side the ticket opens on. The phone sheet opens from a Long/Short tap. */
  defaultSide?: 'buy' | 'sell';
  /** Called after the exchange accepts an order. */
  onPlaced?: () => void;
}) {
  const sheet = variant === 'sheet';
  const { address, authenticated } = usePolymarketWalletClient();
  const { token, wallet, orderPrefill, setOrderPrefill, refreshWallet, refreshPositions, refreshFills, sessionSyncing, sessionSyncingSigner, sessionSyncStage } = useStore(useShallow((s) => ({ token: s.token, wallet: s.wallet, orderPrefill: s.orderPrefill, setOrderPrefill: s.setOrderPrefill, refreshWallet: s.refreshWallet, refreshPositions: s.refreshPositions, refreshFills: s.refreshFills, sessionSyncing: s.sessionSyncing, sessionSyncingSigner: s.sessionSyncingSigner, sessionSyncStage: s.sessionSyncStage })));
  const currentSessionSyncing = sessionSyncing && sessionSyncingSigner === address?.toLowerCase();
  const { canTrade, expired, nearExpiry, renewing, renew, walletReady, walletLoading, walletFailed, walletNetworkMismatch, retryWallet, restoreState, sessionOpenPending, sessionStatus } = useTradingSession();
  // Only for the rewards account that matches the connected wallet; the store is not tick-driven.
  const rewardsProfile = useRewardsStore((s) =>
    s.status === 'joined' && s.profile && address && s.profile.address === address.toLowerCase() ? s.profile : null);
  const role = getAccountRole(address);
  const flags = getFeatureFlags();
  const viewerBlocked = role === 'viewer';
  const [side, setSide] = useState<'buy' | 'sell'>(defaultSide);
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [leverage, setLeverage] = useState(5);
  const [marginMode, setMarginMode] = useState<'isolated' | 'cross'>('isolated');
  const [timeInForce, setTimeInForce] = useState<TimeInForce>('GTC');
  const [postOnly, setPostOnly] = useState(false);
  const [reduceOnly, setReduceOnly] = useState(false);
  const [amountMode, setAmountMode] = useState<AmountMode>('usd');
  const [size, setSize] = useState('');
  const [usdAmount, setUsdAmount] = useState('');
  const [price, setPrice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attributionCheckFailed, setAttributionCheckFailed] = useState(false);
  const [attributionCheckBusy, setAttributionCheckBusy] = useState(false);
  const [attributionCheckMessage, setAttributionCheckMessage] = useState('');
  const [lastFill, setLastFill] = useState<string | null>(null);
  const [confirmOrders, setConfirmOrders] = useState(true);
  const [slippage, setSlippage] = useState(DEFAULT_SLIPPAGE_PCT);
  // Best price on the side this order would take, for the worst-price preview.
  const bestTake = useStore((s) => (s.orderBook?.marketId === market.id
    ? (side === 'buy' ? s.orderBook.asks[0]?.price : s.orderBook.bids[0]?.price)
    : undefined));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [feeApprovalNeeded, setFeeApprovalNeeded] = useState(false);
  const [feeApprovalBusy, setFeeApprovalBusy] = useState(false);
  const [feeApprovalError, setFeeApprovalError] = useState<string | null>(null);
  const builderFeeSettings = useBuilderFee((s) => s.settings);
  const [feeSchedule, setFeeSchedule] = useState<Awaited<ReturnType<typeof api.getPerpsFeeSchedule>>>([]);
  useEffect(() => {
    let active = true;
    void api.getPerpsFeeSchedule().then((fees) => { if (active) setFeeSchedule(fees); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const submitInFlight = useRef(false);
  const [useTpSl, setUseTpSl] = useState(false);
  const [takeProfitPrice, setTakeProfitPrice] = useState('');
  const [stopLossPrice, setStopLossPrice] = useState('');
  const confirmOpenRef = useRef(false);
  const handleSubmitRef = useRef<() => void>(() => {});
  confirmOpenRef.current = confirmOpen;

  useEffect(() => {
    if (!token) return;
    api.getSettings(token).then((s) => {
      setConfirmOrders(s.trading.confirmOrders);
      if (s.trading.maxSlippagePct > 0) setSlippage(s.trading.maxSlippagePct);
      setLeverage(s.defaultLeverage);
      setMarginMode(s.defaultMarginMode);
    });
  }, [token]);

  useEffect(() => {
    setFeeApprovalNeeded(false);
    setFeeApprovalError(null);
  }, [address, token]);

  useEffect(() => {
    if (!orderPrefill) return;
    setOrderType('limit');
    setSide(orderPrefill.side);
    setPrice(String(orderPrefill.price));
    setOrderPrefill(null);
  }, [orderPrefill, setOrderPrefill]);

  const priceNum = orderType === 'limit' ? parseFloat(price) || market.markPrice : market.markPrice;
  const worstPrice = (() => {
    // Same function the order builder uses, so the preview is exactly what is sent.
    try { return Number(worstMarketPrice(side, bestTake ?? market.markPrice, slippage, market.priceDecimals ?? 2)); } catch { return null; }
  })();
  const sizeNum = parseFloat(size) || 0;
  const notional = sizeNum * priceNum;
  const margin = calcInitialMargin(notional, leverage);
  const costs = builderFeeSettings
    ? estimateOrderCosts(market, notional, Number(builderFeeSettings.feeRate), feeSchedule)
    : null;
  const positionSide = side === 'buy' ? 'long' : 'short';
  const liqPrice = sizeNum > 0
    ? calcLiquidationPrice(positionSide, priceNum, leverage, market.maintenanceMarginPct)
    : 0;

  const setFromUsd = (val: string) => {
    setUsdAmount(val);
    const usd = parseFloat(val);
    if (!val || Number.isNaN(usd)) {
      setSize('');
      return;
    }
    setSize(sizeFromUsd(usd, priceNum, market));
  };

  const setFromSize = (val: string) => {
    setSize(val);
    const s = parseFloat(val);
    if (!val || Number.isNaN(s)) {
      setUsdAmount('');
      return;
    }
    setUsdAmount((s * priceNum).toFixed(2));
  };

  const applyNotionalBudget = (budgetUsd: number) => {
    setAmountMode('usd');
    setUsdAmount(budgetUsd.toFixed(2));
    setSize(sizeFromUsd(budgetUsd, priceNum, market));
  };
  // "Set limit price from chart": the chart sends the clicked price.
  useEffect(() => {
    const onPrice = (e: Event) => {
      const d = (e as CustomEvent<{ symbol: string; price: number }>).detail;
      if (!d || d.symbol !== market.symbol || !(d.price > 0)) return;
      setOrderType('limit');
      setPrice(d.price.toFixed(market.priceDecimals ?? 2));
    };
    window.addEventListener('perpsx:chart-price', onPrice);
    return () => window.removeEventListener('perpsx:chart-price', onPrice);
  }, [market.symbol, market.priceDecimals]);

  // Keyboard shortcuts register once per wallet/leverage change; read the
  // latest closure so a size shortcut uses the current price and market.
  const applyNotionalBudgetRef = useRef(applyNotionalBudget);
  applyNotionalBudgetRef.current = applyNotionalBudget;

  const clearAmounts = () => {
    setSize('');
    setUsdAmount('');
  };

  const submitOrder = async () => {
    // React state updates are async. A fast second tap (common on mobile) can
    // arrive before `loading` renders and otherwise send the same order twice.
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    setLoading(true);
    setError('');
    setAttributionCheckFailed(false);
    setAttributionCheckMessage('');
    setLastFill(null);
    setFeeApprovalNeeded(false);
    setFeeApprovalError(null);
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
        ...(orderType === 'market' ? { maxSlippagePct: slippage } : {}),
      } as const;

      const result = await api.placeOrder(token!, orderReq);
      setLastFill(result.message ?? `Order ${result.order.status}`);
      clearAmounts();
      setConfirmOpen(false);
      onPlaced?.();
      await refreshWallet();
      await refreshPositions();
      await refreshFills();
    } catch (e) {
      const normalized = normalizeTradingError(e);
      if (normalized.code === 'FEE_APPROVAL') {
        setConfirmOpen(false);
        setFeeApprovalNeeded(true);
        setFeeApprovalError(null);
      } else {
        setError(normalized.message);
        setAttributionCheckFailed(normalized.code === 'BUILDER_APPROVAL_STATUS' || normalized.code === 'ATTRIBUTION_UNAVAILABLE');
      }
    } finally {
      submitInFlight.current = false;
      setLoading(false);
    }
  };

  const retryAttributionCheck = async () => {
    if (!token || attributionCheckBusy) return;
    setAttributionCheckBusy(true);
    setAttributionCheckMessage('');
    try {
      await api.verifyOrderAttribution();
      setError('');
      setAttributionCheckFailed(false);
      setAttributionCheckMessage('Checks verified. Review your order and submit it again.');
    } catch (e) {
      const normalized = normalizeTradingError(e);
      if (normalized.code === 'FEE_APPROVAL') {
        setError('');
        setAttributionCheckFailed(false);
        setFeeApprovalNeeded(true);
        setFeeApprovalError(null);
      } else {
        setError(normalized.message);
        setAttributionCheckFailed(normalized.code === 'BUILDER_APPROVAL_STATUS' || normalized.code === 'ATTRIBUTION_UNAVAILABLE');
      }
    } finally {
      setAttributionCheckBusy(false);
    }
  };

  const approveFee = async () => {
    const session = getActiveSession();
    if (!session) {
      setFeeApprovalError('Your Polymarket trading session is not open. Reconnect and try again.');
      return;
    }
    setFeeApprovalBusy(true);
    setFeeApprovalError(null);
    try {
      await approveBuilderFee(session);
      setFeeApprovalNeeded(false);
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      setFeeApprovalError(/reject|denied|cancel/i.test(message)
        ? 'Wallet approval was cancelled. No order was placed and no fee was charged.'
        : 'Wallet approval could not be completed. No order was placed and no fee was charged. You can try again when ready.');
    } finally {
      setFeeApprovalBusy(false);
    }
  };

  const handleSubmit = () => {
    if (loading) return;
    if (!authenticated || !token) { setError('Connect wallet'); return; }
    if (!canTrade) { setError('Renew your trading session to trade'); return; }
    if (viewerBlocked) { setError('Viewer role — change in Settings'); return; }
    if (sizeNum <= 0) { setError('Enter a valid amount'); return; }
    if (sizeNum < market.minOrderSize) {
      setError(`Min size ${market.minOrderSize}`);
      return;
    }
    if (!reduceOnly && wallet && margin > wallet.availableBalance) {
      setError(`Insufficient margin — need $${margin.toFixed(2)}`);
      window.dispatchEvent(new Event('perpsx:fund'));
      return;
    }
    if (leverage > market.maxLeverage) {
      setError(`Max leverage is ${market.maxLeverage}x`);
      return;
    }
    if (confirmOrders) {
      setConfirmOpen(true);
      return;
    }
    void submitOrder();
  };

  handleSubmitRef.current = handleSubmit;

  useEffect(() => {
    if (!actionsEnabled) return;
    registerTradeActions({
      submit: () => { handleSubmitRef.current(); },
      cancelConfirm: () => setConfirmOpen(false),
      setSide,
      setOrderType,
      applySizePct: (pct) => {
        if (!wallet || wallet.availableBalance <= 0) return;
        applyNotionalBudgetRef.current(wallet.availableBalance * leverage * pct);
      },
      cancelAll: () => {
        window.dispatchEvent(new CustomEvent('perpsx:cancel-all'));
      },
      switchBottomPanel: onSwitchBottomPanel,
      isConfirmOpen: () => confirmOpenRef.current,
      isInputFocused: () => {
        const el = document.activeElement;
        return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
      },
    });
    return () => unregisterTradeActions([
      'submit', 'cancelConfirm', 'setSide', 'setOrderType', 'applySizePct',
      'cancelAll', 'switchBottomPanel', 'isConfirmOpen', 'isInputFocused',
    ]);
  }, [wallet, leverage, onSwitchBottomPanel, actionsEnabled]);

  // Keep USD in sync when price changes (limit order price edits)
  useEffect(() => {
    if (!size || amountMode !== 'size') return;
    const s = parseFloat(size);
    if (!Number.isNaN(s) && s > 0) setUsdAmount((s * priceNum).toFixed(2));
  }, [priceNum, amountMode, size]);

  return (
    <>
      <Shell sheet={sheet} compact={compact}>
        <div className={clsx('flex items-center justify-between gap-3 border-b border-white/[0.07] pb-3', sheet && 'sr-only')}>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-white">Order ticket</h2>
            <p className="mt-0.5 truncate text-[11px] text-text-dim">{market.symbol} · {orderType === 'market' ? 'Market order' : 'Limit order'}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[9px] font-semibold uppercase tracking-[0.13em] text-text-dim">Available</p>
            <p className="mt-0.5 font-data text-xs font-medium tabular-nums text-white">
              {wallet ? `$${wallet.availableBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '—'}
            </p>
          </div>
        </div>
        {sheet && (
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-[11px] text-text-dim">{orderType === 'market' ? 'Market order' : 'Limit order'}</p>
            <p className="shrink-0 text-[11px] text-text-dim">
              Available{' '}
              <span className="font-data font-medium tabular-nums text-white">
                {wallet ? `$${wallet.availableBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '—'}
              </span>
            </p>
          </div>
        )}
        {/* Side switch: one track; the selected side is a solid fill in its colour. */}
        <div role="radiogroup" aria-label="Order side" className="grid grid-cols-2 gap-1 p-1 rounded-[var(--radius-control)] border border-border bg-surface-2">
          {(['buy', 'sell'] as const).map((s) => {
            const on = side === s;
            return (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setSide(s)}
                className={clsx(
                  'h-9 rounded-[calc(var(--radius-control)-4px)] text-sm font-semibold transition-colors duration-150 focus-ring',
                  on && s === 'buy' && 'bg-green text-black',
                  on && s === 'sell' && 'bg-red text-black',
                  !on && 'text-text-muted hover:text-white hover:bg-white/[0.04]',
                )}
              >
                {s === 'buy' ? 'Long' : 'Short'}
              </button>
            );
          })}
        </div>

        <Tabs fill label="Order type" tabs={[{ id: 'market', label: 'Market' }, { id: 'limit', label: 'Limit' }]} active={orderType} onChange={(id) => setOrderType(id as 'market' | 'limit')} />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="flex justify-between text-xs text-text-muted mb-1.5">
              <span>Leverage</span>
              <span className="text-white font-medium tabular-nums">{leverage}x</span>
            </div>
            <input
              type="range"
              min={1}
              max={market.maxLeverage}
              value={leverage}
              onChange={(e) => setLeverage(Number(e.target.value))}
              aria-label="Leverage"
              className="w-full"
            />
          </div>
          <div className="flex flex-col justify-end">
            <Tabs fill size="sm" label="Margin mode" tabs={[{ id: 'isolated', label: 'Isolated' }, { id: 'cross', label: 'Cross' }]} active={marginMode} onChange={(id) => setMarginMode(id as 'isolated' | 'cross')} />
          </div>
        </div>

        {orderType === 'limit' && (
          <div className="space-y-3 p-3 rounded-[var(--radius-control)] bg-surface-2/50 border border-border">
            <Input label="Limit price" type="number" placeholder={market.markPrice.toFixed(market.priceDecimals ?? 2)} value={price} onChange={(e) => setPrice(e.target.value)} />
            <Tabs fill size="sm" label="Time in force" tabs={[{ id: 'GTC', label: 'GTC' }, { id: 'IOC', label: 'IOC' }, { id: 'FOK', label: 'FOK' }]} active={timeInForce} onChange={(id) => setTimeInForce(id as TimeInForce)} />
            <label className="flex min-h-11 md:min-h-0 items-center gap-2 text-xs text-text-muted cursor-pointer">
              <input type="checkbox" checked={postOnly} onChange={(e) => setPostOnly(e.target.checked)} className="h-4 w-4 rounded accent-white" />
              Post only
            </label>
          </div>
        )}

        {/* Amount: USD or contracts */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Tabs
              size="sm"
              label="Amount unit"
              tabs={[
                { id: 'usd', label: 'pUSD' },
                { id: 'size', label: 'Size' },
              ]}
              active={amountMode}
              onChange={(id) => setAmountMode(id as AmountMode)}
            />
            {sizeNum > 0 && (
              <span className="text-micro text-text-dim tabular-nums shrink-0">
                {amountMode === 'usd'
                  ? `${sizeNum.toFixed(qtyDecimals(market))} ${market.symbol}`
                  : `$${notional.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
              </span>
            )}
          </div>

          {amountMode === 'usd' ? (
            <Input
              label="Position value (pUSD)"
              type="number"
              inputMode="decimal"
              placeholder="1000"
              value={usdAmount}
              onChange={(e) => setFromUsd(e.target.value)}
            />
          ) : (
            <Input
              label={`Size (${market.symbol})`}
              type="number"
              inputMode="decimal"
              placeholder={`Min ${market.minOrderSize}`}
              value={size}
              onChange={(e) => setFromSize(e.target.value)}
            />
          )}

          {/* Height is reserved so the ticket does not jump when the preview appears. */}
          <p className="min-h-[1rem] text-micro text-text-dim tabular-nums px-0.5" aria-live="polite">
            {sizeNum > 0 && <>≈ {sizeNum.toFixed(qtyDecimals(market))} @ ${fmtPrice(priceNum, market.priceDecimals ?? 2)} · ${notional.toLocaleString(undefined, { maximumFractionDigits: 2 })} notional</>}
          </p>
        </div>

        {flags.advancedOrders && wallet && wallet.availableBalance > 0 && (
          <div className="flex gap-1.5">
            {[0.25, 0.5, 0.75, 1].map((pct) => (
              <button
                key={pct}
                type="button"
                className="flex-1 text-micro py-1.5 rounded-lg border border-border text-text-dim hover:text-white hover:border-border-hover"
                onClick={() => applyNotionalBudget(wallet.availableBalance * leverage * pct)}
              >
                {pct === 1 ? 'Max' : `${pct * 100}%`}
              </button>
            ))}
          </div>
        )}

        {!reduceOnly && (
          <RiskSizer market={market} side={side} entry={priceNum} leverage={leverage}
            available={wallet ? wallet.availableBalance : null}
            onApply={(qty, stop) => {
              setAmountMode('size');
              setSize(String(qty));
              setUsdAmount((qty * priceNum).toFixed(2));
              setUseTpSl(true);
              setStopLossPrice(String(stop));
            }} />
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
          <label className="flex min-h-11 md:min-h-0 items-center gap-2 text-text-muted cursor-pointer">
            <input type="checkbox" checked={reduceOnly} onChange={(e) => setReduceOnly(e.target.checked)} className="h-4 w-4 rounded accent-white" />
            Reduce only
          </label>
          <label className="flex min-h-11 md:min-h-0 items-center gap-2 text-text-muted cursor-pointer">
            <input type="checkbox" checked={useTpSl} onChange={(e) => setUseTpSl(e.target.checked)} className="h-4 w-4 rounded accent-white" />
            TP / SL
          </label>
        </div>

        {useTpSl && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <Input label="Take profit" type="number" value={takeProfitPrice} onChange={(e) => setTakeProfitPrice(e.target.value)} />
              <Input label="Stop loss" type="number" value={stopLossPrice} onChange={(e) => setStopLossPrice(e.target.value)} />
            </div>
            <p className="text-[11px] leading-relaxed text-text-dim">
              Triggers use mark price and arm only after the entry fills completely. A partial fill can leave exposure without TP/SL protection.
            </p>
          </div>
        )}

        {orderType === 'market' && (
          <div>
            <div className="mb-1.5 flex items-baseline justify-between text-xs">
              <span className="text-text-muted" title="The order fills up to this distance from the best price; anything beyond is cancelled.">Max slippage</span>
              <span className="tabular-nums text-text-dim">
                {worstPrice != null ? <>Worst fill ${fmtPrice(worstPrice, market.priceDecimals ?? 2)}</> : '—'}
              </span>
            </div>
            <div role="radiogroup" aria-label="Max slippage" className="grid grid-cols-5 gap-1">
              {SLIPPAGE_PRESETS.map((p) => (
                <button key={p} type="button" role="radio" aria-checked={slippage === p}
                  onClick={() => {
                    setSlippage(p);
                    if (token) void api.updateSettings(token, { trading: { maxSlippagePct: p } } as never).catch(() => {});
                  }}
                  className={clsx('rounded-[calc(var(--radius-control)-4px)] border py-2 text-xs font-medium tabular-nums transition-colors focus-ring md:py-1',
                    slippage === p ? 'border-white/[0.2] bg-white/[0.08] text-white' : 'border-border text-text-muted hover:text-white')}>
                  {p}%
                </button>
              ))}
            </div>
          </div>
        )}

        {/*
          On a phone this block is pinned to the bottom of the sheet. The size
          field is near the top of a form taller than the screen, and the three
          numbers that decide whether the order is sane — notional, margin and
          liquidation price — must not scroll out of sight while it is typed.
        */}
        <div className={clsx('flex flex-col gap-3', sheet && 'sticky bottom-0 -mx-4 -mb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-white/[0.08] bg-surface px-4 pb-[calc(0.875rem+env(safe-area-inset-bottom))] pt-3 sm:-mb-4')}>
        <div className="space-y-1.5 py-2.5 px-3 rounded-[var(--radius-control)] bg-surface-2/40 border border-border text-xs">
          <Row label="Notional" value={`$${notional.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
          <Row label="Margin" value={`$${margin.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
          {costs && notional > 0 && <>
            <Row label="Est. platform fee (upper estimate)" value={`$${costs.platformFee.toFixed(4)}`} />
            <Row label="Est. PerpsX fee" value={`$${costs.builderFee.toFixed(4)}`} />
            <Row label="Est. total fees" value={`$${costs.total.toFixed(4)}`} />
          </>}
          {!costs && builderFeeSettings && notional > 0 && <>
            <Row label="Est. platform fee" value="Unavailable" />
            <Row label="Est. PerpsX fee" value={`$${(notional * Number(builderFeeSettings.feeRate)).toFixed(4)}`} />
          </>}
          <Row label="Liquidation price" value={liqPrice > 0 ? `$${fmtPrice(liqPrice, market.priceDecimals ?? 2)}` : '—'} warn />
          {rewardsProfile && notional > 0 && (
            <div className="flex justify-between gap-3">
              <span className="text-text-muted" title="Estimate if the order fills in full now. Daily cap applies.">Est. rewards</span>
              <Link href="/rewards" className="tabular-nums font-medium text-white underline decoration-white/25 underline-offset-2 hover:decoration-white">
                +{estimateOrderPoints(notional, orderType === 'limit' && postOnly, rewardsProfile.tier.multiplier).toLocaleString(undefined, { maximumFractionDigits: 2 })} pts
              </Link>
            </div>
          )}
        </div>

        {builderFeeSettings && (
          <p className="text-micro leading-relaxed text-text-dim">
            PerpsX fee {formatFeeRate(builderFeeSettings.feeRate)} on filled notional, plus Polymarket&apos;s fee. <Link href="/legal/fees" className="underline underline-offset-2 hover:text-white">Fees</Link>
          </p>
        )}

        {feeApprovalNeeded && builderFeeSettings && (
          <div className="space-y-3 rounded-[var(--radius-control)] border border-border bg-surface-2/40 p-3" role="group" aria-label="PerpsX fee approval">
            <p className="text-xs leading-relaxed text-text-muted">
              PerpsX fee: <span className="font-medium text-white">{formatFeeRate(builderFeeSettings.feeRate)}</span> of filled notional, in addition to Polymarket&apos;s fee. See the <Link href="/legal/fees" className="underline underline-offset-2 hover:text-white">Fees page</Link>. Your order has not been sent.
            </p>
            {feeApprovalError && <p className="text-xs text-text-muted" role="status">{feeApprovalError}</p>}
            <Button variant="secondary" size="sm" className="w-full" loading={feeApprovalBusy} disabled={feeApprovalBusy} onClick={() => void approveFee()}>
              {feeApprovalBusy ? 'Waiting for wallet approval…' : 'Approve fee in wallet'}
            </Button>
          </div>
        )}

        {error && <div className="space-y-2 rounded-[var(--radius-control)] border border-red/25 bg-red/5 p-3" role="alert">
          <p className="text-xs leading-relaxed text-red">{error}</p>
          {requiresSessionRecovery(error) && <TradingSessionsSettings recoveryOnly />}
          {attributionCheckFailed && <Button variant="secondary" size="sm" className="w-full" loading={attributionCheckBusy} disabled={attributionCheckBusy} onClick={() => void retryAttributionCheck()}>
            {attributionCheckBusy ? 'Verifying trading setup…' : 'Retry verification'}
          </Button>}
        </div>}
        {attributionCheckMessage && <p className="text-xs text-green" role="status">{attributionCheckMessage}</p>}
        {lastFill && <p className="text-xs text-green">{lastFill}</p>}

        {!authenticated ? (
          <div className="flex justify-center pt-1">
            <WalletConnectButton label="Sign in to trade" variant="primary" className="min-w-[13rem]" />
          </div>
        ) : walletFailed ? (
          <div className="space-y-2">
            <p className="text-xs text-amber-400 text-center">Wallet not responding</p>
            <Button variant="secondary" size="lg" className="w-full" onClick={retryWallet}>
              Retry
            </Button>
          </div>
        ) : authenticated && !token && (restoreState === 'timed_out' || restoreState === 'failed') ? (
          <div className="space-y-2">
            <p className="text-xs text-amber-400 text-center">
              {sessionOpenPending ? 'Polymarket is still checking the existing session. No second session will be started.' : walletNetworkMismatch ? 'Switch your wallet to Polygon to refresh your trading session.' : 'The session check needs a retry.'}
            </p>
            <Button variant="secondary" size="lg" className="w-full" disabled={sessionOpenPending || renewing || !walletReady} onClick={() => void renew()}>
              {sessionOpenPending ? 'Session check still running…' : renewing ? (walletNetworkMismatch ? 'Switching network…' : 'Checking…') : walletNetworkMismatch ? 'Switch to Polygon & retry' : 'Retry session check'}
            </Button>
          </div>
        ) : authenticated && !token && restoreState === 'approval_required' && !currentSessionSyncing && walletReady ? (
          <div className="space-y-2">
            <p className="text-xs text-text-muted text-center">{walletNetworkMismatch ? 'Switch your wallet to Polygon before approving the 7-day trading session. This signature does not move funds.' : 'Tap to approve a 7-day Polymarket trading session. This signature does not move funds.'}</p>
            <Button variant="secondary" size="lg" className="w-full" disabled={renewing || sessionOpenPending} onClick={() => void renew()}>
              {sessionOpenPending ? 'Checking session…' : renewing ? (walletNetworkMismatch ? 'Switching network…' : 'Waiting for wallet…') : walletNetworkMismatch ? 'Switch to Polygon & continue' : 'Approve trading session'}
            </Button>
          </div>
        ) : currentSessionSyncing || walletLoading || !walletReady || !token ? (
          <Button variant="secondary" size="lg" className="w-full" disabled>
            {walletLoading || sessionSyncStage === 'preparing_wallet'
              ? 'Preparing wallet…'
              : sessionSyncStage === 'verifying_access'
                ? 'Checking access…'
                : sessionSyncStage === 'restoring_session'
                  ? 'Restoring session…'
                  : sessionSyncStage === 'finishing_sign_in'
                    ? 'Finishing sign-in…'
                    : 'Preparing session…'}
          </Button>
        ) : viewerBlocked ? (
          <div className="space-y-2">
            <p className="text-xs text-amber-400 text-center">Viewer — see Settings</p>
            <Button variant="secondary" size="lg" className="w-full" onClick={() => { window.location.href = '/settings'; }}>
              Settings
            </Button>
          </div>
        ) : !canTrade ? (
          <div className="space-y-2">
            <p className="text-xs text-amber-400 text-center">
              {sessionStatus === 'checking' ? 'Checking trading session…'
                : sessionStatus === 'unavailable' ? 'Session check unavailable'
                  : expired ? 'Session expired'
                    : sessionStatus === 'disconnected' ? 'Connect your wallet to trade'
                      : 'Trading approval needed'}
            </p>
            <Button variant="secondary" size="lg" className="w-full" disabled={renewing || walletLoading || sessionStatus === 'checking' || !walletReady} onClick={() => void renew()}>
              {renewing ? (walletNetworkMismatch ? 'Switching network…' : 'Checking…') : walletLoading ? 'Waiting…' : sessionStatus === 'checking' ? 'Checking session…' : sessionStatus === 'unavailable' ? (walletNetworkMismatch ? 'Switch to Polygon & retry' : 'Retry session check') : sessionStatus === 'disconnected' ? 'Connect wallet' : walletNetworkMismatch ? 'Switch to Polygon & continue' : 'Approve session'}
            </Button>
          </div>
        ) : (
          <>
            {nearExpiry && (
              <button type="button" onClick={() => void renew()} disabled={renewing} className="text-micro text-amber-400 text-center w-full hover:underline disabled:opacity-50">
                {renewing ? 'Renewing…' : 'Renew session'}
              </button>
            )}
            <Button variant={side === 'buy' ? 'buy' : 'sell'} size="lg" className="w-full" disabled={loading || !token || !canTrade} onClick={handleSubmit}>
              {loading ? 'Submitting…' : `${side === 'buy' ? 'Long' : 'Short'} ${market.symbol}`}
            </Button>
            {!sheet && <p className="text-micro text-text-dim text-center">Press ? for keyboard shortcuts</p>}
          </>
        )}
        </div>
      </Shell>

      <Dialog
        open={confirmOpen}
        onClose={() => !loading && setConfirmOpen(false)}
        title="Confirm order"
        footer={
          <DialogActions
            onCancel={() => setConfirmOpen(false)}
            onConfirm={() => void submitOrder()}
            confirmLabel={`${side === 'buy' ? 'Long' : 'Short'} ${market.symbol}`}
            loading={loading}
            confirmVariant={side === 'buy' ? 'buy' : 'sell'}
          />
        }
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-text-muted">Side</span>
            <span className={clsx('text-sm font-medium capitalize', side === 'buy' ? 'text-green' : 'text-red')}>
              {side === 'buy' ? 'Long' : 'Short'}
            </span>
          </div>
          <Row label="Market" value={market.symbol} />
          <Row label="Type" value={orderType} />
          <Row label="Price" value={orderType === 'limit' ? `$${fmtPrice(priceNum, market.priceDecimals ?? 2)}` : `Market, worst $${worstPrice != null ? fmtPrice(worstPrice, market.priceDecimals ?? 2) : '—'} (${slippage}% max slippage)`} />
          <Row label="Size" value={`${sizeNum.toFixed(qtyDecimals(market))} ${market.symbol}`} />
          <Row label="Notional" value={`$${notional.toFixed(2)}`} />
          <Row label="Leverage" value={`${leverage}x`} />
          <Row label="Margin mode" value={marginMode} />
          <Row label="Margin" value={`$${margin.toFixed(2)}`} />
          {/* The number that decides whether this position survives. It was
              shown in the ticket but not in the confirmation, which is the
              last place it can change anyone's mind. */}
          <Row
            label="Liquidation price"
            value={liqPrice > 0 ? `$${fmtPrice(liqPrice, market.priceDecimals ?? 2)}` : '—'}
            warn={liqPrice > 0}
          />
          {reduceOnly && <Row label="Reduce only" value="Yes" />}
          {useTpSl && (takeProfitPrice || stopLossPrice) && (
            <>
              {takeProfitPrice && <Row label="Take profit" value={`$${takeProfitPrice}`} positive />}
              {stopLossPrice && <Row label="Stop loss" value={`$${stopLossPrice}`} warn />}
            </>
          )}

          {/* Costs that keep running after the fill. Stated as the venue
              reports them; nothing here is an estimate of a filled amount. */}
          <div className="space-y-1.5 border-t border-border pt-3 text-[11px] leading-relaxed text-text-dim">
            <p>
              Funding{' '}
              <span className={clsx('font-data tabular-nums', market.fundingRate > 0 ? 'text-red' : market.fundingRate < 0 ? 'text-green' : 'text-text-muted')}>
                {fmtFundingRate(market.fundingRate)}
              </span>{' '}
              every {market.fundingIntervalHours ?? 1}h
              {market.fundingRate !== 0 && <> — {market.fundingRate > 0 ? 'longs pay shorts' : 'shorts pay longs'} at the current rate.</>}
            </p>
            <p>
              {builderFeeSettings
                ? <>PerpsX fee {formatFeeRate(builderFeeSettings.feeRate)} on filled notional, plus Polymarket&apos;s trading fee. </>
                : <>Polymarket&apos;s trading fee applies on fill. </>}
              <Link href="/legal/fees" className="underline underline-offset-2 hover:text-white">Fees</Link>
            </p>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/**
 * The ticket's outer frame. In the desktop terminal it is a panel card; inside
 * the phone sheet the dialog already provides the surface, border and padding,
 * so a second card would read as a box inside a box.
 */
function Shell({ sheet, compact, children }: { sheet: boolean; compact?: boolean; children: React.ReactNode }) {
  if (sheet) return <div className="flex flex-col gap-3">{children}</div>;
  return (
    <Card className={clsx('terminal-panel flex flex-col !rounded-[var(--radius-panel)]', compact ? 'gap-3 p-3' : 'gap-3 p-4')}>
      {children}
    </Card>
  );
}

function Row({ label, value, warn, positive }: { label: string; value: string; warn?: boolean; positive?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-text-muted">{label}</span>
      <span className={clsx('tabular-nums font-medium text-right', warn && 'text-red', positive && 'text-green', !warn && !positive && 'text-white')}>{value}</span>
    </div>
  );
}
