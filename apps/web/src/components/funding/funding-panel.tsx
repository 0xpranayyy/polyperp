'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { api, fundingApi } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { downloadCsv } from '@/lib/csv';
import { getFeatureFlags } from '@/lib/feature-flags';
import { useAccountData } from '@/hooks/use-account-data';
import { AccountPageGate } from '@/components/account-page-gate';
import { Button } from '@/components/ui';
import { Card, Input, Badge, PageHeader, EmptyState, Skeleton } from '@/components/ui';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Clock, Download, Wallet } from 'lucide-react';
import { signedUsd, timeAgo, usd } from '@/lib/format-account';
import { WalletBalance } from '@/components/account/wallet-balance';
import { FundingOutcomeError, getDirectFundingAttempt, MIN_DEPOSIT_PUSD } from '@/lib/polymarket/funding';
import { IndeterminateResultError } from '@/lib/retry';
import type { LedgerEntry } from '@polyperp/shared';
import { CardOnramp } from '@/components/funding/card-onramp';
import { useBridgeAssets, useConnectedEvmWallet, useFundingDeps, FundingContext, usePolBalance, usePolymarketWallet, useWalletPusd } from '@/hooks/use-funding';
import { formatEther } from 'viem';
import { walletSetupAvailable } from '@/lib/polymarket/funding-client';
import { BridgeDeposit } from '@/components/funding/bridge-deposit';
import { WithdrawExternal } from '@/components/funding/withdraw-external';
import { OperationCard } from '@/components/funding/operation-card';
import { fromBaseUnits, PUSD_DECIMALS, toBaseUnits } from '@/lib/bridge/assets';
import type { DepositOp } from '@/lib/bridge/ops';
import { useContext } from 'react';
import { useBetaClientStatus } from '@/lib/beta-client';


/**
 * A one-click retry is only safe when nothing could have been applied. After an
 * indeterminate signed request or a reorg, the user must check Activity first.
 */
function retryAllowed(e: unknown): boolean {
  if (e instanceof IndeterminateResultError) return false;
  if (e instanceof FundingOutcomeError) return e.retryable;
  return true;
}

function statusBadge(status?: LedgerEntry['status']) {
  if (!status || status === 'confirmed') return null;
  const variant = status === 'pending' || status === 'submitted' ? 'default' : 'red';
  return <Badge variant={variant}>{status}</Badge>;
}

/**
 * For accounts that trade as the bare connected wallet (opened before PerpsX
 * could create Polymarket wallets): create the Polymarket wallet and switch the
 * session to it. Funds in the old wallet stay there until moved.
 */
function MethodSwitch({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { id: string; label: string }[] }) {
  return (
    <div className="mb-4">
      <p className="mb-1.5 text-xs text-text-muted">{label}</p>
      <div role="group" aria-label={label} className="grid gap-1 rounded-[var(--radius-control)] border border-border bg-surface-2 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}
            className={clsx('min-h-11 rounded-md px-1 py-2 text-[12.5px] font-medium leading-tight transition-colors focus-ring',
              value === o.id ? 'bg-white/[0.1] text-white' : 'text-text-muted hover:text-white')}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function BridgeUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-[var(--radius-control)] border border-red/30 bg-red/[0.06] px-4 py-3 text-sm text-red">
      <p>The Polymarket bridge is unavailable: {message}</p>
      <Button size="sm" variant="secondary" className="mt-2" onClick={onRetry}>Try again</Button>
    </div>
  );
}

export default function FundingPanel({ compact = false }: { compact?: boolean }) {
  const betaStatus = useBetaClientStatus();
  const recoveryOnly = betaStatus === 'recovery_only';
  const account = useAccountData(15_000);
  const { wallet, refresh, canTrade, token } = account;
  const activity = useRef<HTMLHeadingElement>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [depositAmt, setDepositAmt] = useState('');
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [reviewedWithdrawal, setReviewedWithdrawal] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Which action is in flight, so only that button shows progress.
  const [busyAction, setBusyAction] = useState<'deposit' | 'withdraw' | null>(null);
  const [selectedMode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const mode = recoveryOnly ? 'withdraw' : selectedMode;
  useEffect(() => { if (recoveryOnly) setMode('withdraw'); }, [recoveryOnly]);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [retryAction, setRetryAction] = useState<'deposit' | 'withdraw' | null>(null);
  const [uncertainAction, setUncertainAction] = useState<'deposit' | 'withdraw' | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const flags = getFeatureFlags();

  const [cryptoSource, setCryptoSource] = useState<'wallet' | 'connected' | 'transfer' | 'card'>('wallet');
  const [cardHandoff, setCardHandoff] = useState(0);
  const [withdrawDest, setWithdrawDest] = useState<'wallet' | 'external'>('wallet');
  const polymarketWallet = usePolymarketWallet();
  const fundingDeps = useFundingDeps();
  const bridgeAssets = useBridgeAssets();
  const evmWallet = useConnectedEvmWallet();
  // New users without a Polymarket Deposit Wallet trade as their own wallet (see
  // openPolymarketSession). Every funding step is then a Polygon transaction
  // they pay for in POL, unless the relayer covers it.
  const selfCustodyAccount = !!polymarketWallet && !!token && polymarketWallet.toLowerCase() === token.toLowerCase();
  const [setupAvailable, setSetupAvailable] = useState(false);
  useEffect(() => { void walletSetupAvailable().then(setSetupAvailable); }, []);
  // Deposit Wallet accounts fund through the relayer when the server can sign
  // for it (see getFundingClientForActiveAccount); own-wallet accounts pay gas.
  const gasless = setupAvailable && !!polymarketWallet && !selfCustodyAccount;
  const pol = usePolBalance(selfCustodyAccount && !gasless ? polymarketWallet : null, ledger.length);

  const fundingSessionReady = !!token && canTrade;

  const loadLedger = useCallback(async () => {
    if (!account.token || !account.canTrade) return;
    try {
      setLedger(await api.getLedger(account.token));
    } catch {
      // Preserve the last successful read on a temporary outage.
    } finally {
      setLedgerLoading(false);
    }
  }, [account.token, account.canTrade]);

  const fundingState = useContext(FundingContext);
  const fundingOps = polymarketWallet === fundingState.wallet ? fundingState.ops : [];
  const fundingStorageReady = polymarketWallet === fundingState.wallet && fundingState.storageReady;
  const fundingCloudStatus = fundingState.cloudStatus;
  useEffect(() => {
    if (!token || !polymarketWallet || fundingCloudStatus !== 'on' || loading || !canTrade) return;
    let cancelled = false;
    let checking = false;
    const check = async () => {
      if (checking || document.hidden) return;
      checking = true;
      try {
        for (const kind of ['deposit', 'withdraw'] as const) {
          const attempt = getDirectFundingAttempt(polymarketWallet, kind);
          if (!attempt || cancelled) continue;
          const result = await fundingApi.checkDirectFundingStatus(token, kind).catch(() => 'unknown');
          if (cancelled || fundingApi.polymarketWallet()?.toLowerCase() !== polymarketWallet.toLowerCase()) return;
          if (result === 'confirmed' || result === 'failed') {
            setUncertainAction(null);
            setLastError(null);
            setReceipt(result === 'confirmed' ? 'Transfer confirmed. Updating your balance…' : 'Withdrawal failed. Check Wallet activity.');
            await Promise.all([refresh(), loadLedger()]);
          } else {
            setUncertainAction(kind);
            setLastError(`Checking your ${kind}. Do not submit it again until its status is confirmed.`);
            setRetryAction(null);
          }
        }
      } finally { checking = false; }
    };
    void check();
    const timer = window.setInterval(check, 15000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [polymarketWallet, fundingCloudStatus, loading, token, canTrade, refresh, loadLedger]);
  // Funding requires both browser durability and the authenticated recovery
  // journal. Without the account journal, a refresh on another device could
  // lose an ambiguous submission and invite an unsafe duplicate.
  const fundingReady = (betaStatus === 'active' || recoveryOnly) && !!polymarketWallet && fundingSessionReady && fundingStorageReady && fundingCloudStatus === 'on';
  const walletPusd = useWalletPusd(polymarketWallet, `${ledger.length}:${fundingOps.map((o) => o.stage).join(',')}:${wallet?.balancePusd ?? ''}`);
  let directDepositBase: bigint | null = null;
  try { directDepositBase = toBaseUnits(depositAmt, PUSD_DECIMALS); } catch { /* incomplete amount input */ }
  const directDepositFitsBalance = !walletPusd.failed && walletPusd.value != null && directDepositBase != null
    && directDepositBase <= walletPusd.value && Number.isFinite(Number(depositAmt)) && Number(depositAmt) >= MIN_DEPOSIT_PUSD;
  const refreshPerpsFunding = useCallback(async () => {
    await Promise.all([refresh(), loadLedger()]);
  }, [refresh, loadLedger]);

  useEffect(() => {
    if (!account.token || !account.canTrade) return;
    setLedgerLoading(true);
    void loadLedger();
  }, [account.token, account.canTrade, loadLedger]);

  useEffect(() => {
    const hasPending = ledger.some((e) => e.status === 'pending' || e.status === 'submitted');
    if (!account.token || !account.canTrade || !hasPending) {
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
      return;
    }
    pollRef.current = setInterval(() => {
      void loadLedger();
      void refresh();
    }, 5000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [account.token, account.canTrade, ledger, loadLedger, refresh]);

  const handleDeposit = async () => {
    if (!account.token || !fundingReady || recoveryOnly || !directDepositFitsBalance) {
      pushToast('Wait for your trading session before depositing', 'error');
      return;
    }
    const amount = parseFloat(depositAmt);
    if (!(amount >= MIN_DEPOSIT_PUSD)) {
      pushToast(`Minimum deposit is ${MIN_DEPOSIT_PUSD} pUSD`, 'error');
      return;
    }
    if (walletPusd.value == null || directDepositBase == null) {
      pushToast('Could not verify the pUSD balance in your Polymarket wallet. Refresh and try again.', 'error');
      return;
    }
    if (directDepositBase > walletPusd.value) {
      pushToast('The amount exceeds the pUSD available in your Polymarket wallet.', 'error');
      return;
    }
    setLoading(true);
    setReceipt(null);
    setBusyAction('deposit');
    setLastError(null);
    setRetryAction(null);
    setUncertainAction(null);
    setStatus('Approving…');
    try {
      const result = await api.deposit(account.token, amount, setStatus, polymarketWallet ?? undefined);
      await refresh();
      await loadLedger();
      setStatus(null);
      setDepositAmt('');
      if (result.settled) {
        setReceipt(`${amount} pUSD credited to your Perps account.`);
        pushToast(`${amount} pUSD credited to your Perps account`, 'success');
      } else {
        setReceipt('Deposit pending. Check Wallet activity before sending again.');
        pushToast('Deposit sent on-chain. Perps has not credited it yet; it will show in Activity.', 'info');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Deposit failed';
      setLastError(msg);
      setRetryAction(retryAllowed(e) ? 'deposit' : null);
      setUncertainAction(e instanceof IndeterminateResultError ? 'deposit' : null);
      setStatus(null);
      pushToast(msg, 'error');
    }
    setLoading(false);
    setBusyAction(null);
  };

  const handleWithdraw = async () => {
    if (!account.token || !fundingReady) {
      pushToast('Wait for your trading session before withdrawing', 'error');
      return;
    }
    const amount = parseFloat(withdrawAmt);
    if (!withdrawValid) {
      pushToast('Enter a valid withdraw amount', 'error');
      return;
    }
    setLoading(true);
    setReceipt(null);
    setBusyAction('withdraw');
    setLastError(null);
    setRetryAction(null);
    setUncertainAction(null);
    setStatus('Withdrawing…');
    try {
      const result = await api.withdraw(account.token, amount, setStatus, polymarketWallet ?? undefined);
      await refresh();
      await loadLedger();
      setStatus(null);
      setWithdrawAmt('');
      if (result.settled) {
        setReceipt(`${amount} pUSD sent to your wallet.`);
        pushToast(`${amount} pUSD sent to your wallet`, 'success');
      } else {
        setReceipt(`Withdrawal #${result.withdrawalId} pending. Check Wallet activity before sending again.`);
        pushToast(`Withdrawal #${result.withdrawalId} requested. It is still pending; track it in Activity.`, 'info');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Withdraw failed';
      setLastError(msg);
      setRetryAction(retryAllowed(e) ? 'withdraw' : null);
      setUncertainAction(e instanceof IndeterminateResultError ? 'withdraw' : null);
      setStatus(null);
      pushToast(msg, 'error');
    }
    setLoading(false);
    setBusyAction(null);
  };

  const balance = wallet?.balancePusd ?? 0;
  const lowPolBalance = pol != null && pol < BigInt('100000000000000000');
  const withdrawable = wallet?.inLiquidation ? 0 : wallet?.withdrawable ?? 0;
  let withdrawValid = false;
  try {
    withdrawValid = toBaseUnits(withdrawAmt, PUSD_DECIMALS) > BigInt(0) && Number(withdrawAmt) <= withdrawable;
  } catch { /* Amount is incomplete or too precise. */ }
  const inMargin = wallet?.marginUsed ?? 0;
  const withdrawalKey = JSON.stringify([polymarketWallet, withdrawAmt, withdrawable, withdrawDest]);
  const reviewing = reviewedWithdrawal === withdrawalKey;
  // What is neither withdrawable nor posted as margin: held back by the open-position floor.
  const reserved = Math.max(0, balance - withdrawable - inMargin);
  const breakdown = [
    { label: 'Withdrawable', value: withdrawable, hint: 'Free to move out now', tone: 'bg-brand' },
    { label: 'In margin', value: inMargin, hint: 'Backing open positions', tone: 'bg-[#7cc4ff]' },
    { label: 'Reserved', value: reserved, hint: 'Held by the open-position floor', tone: 'bg-white/30' },
  ];

  const exportLedger = () => {
    downloadCsv(
      `perpsx-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
      ['id', 'type', 'amount', 'status', 'description', 'timestamp'],
      ledger.map((e) => [e.id, e.type, e.amount, e.status ?? '', e.description, e.timestamp]),
    );
  };

  return (
    <AccountPageGate state={account} connectTitle="Connect to deposit and withdraw" connectDescription="Your pUSD balance lives in your Polymarket account. Connect a wallet to see it, deposit from supported chains, or withdraw.">
      <div className={compact ? "min-w-0 [overflow-wrap:anywhere]" : "max-w-[880px] mx-auto px-4 pt-5 sm:pt-8 pb-0 md:pb-8 animate-fade-in"}>
        {!compact && (
        <PageHeader
          title="Wallet"
          description={<>Move pUSD collateral in and out of Polymarket Perps. Minimum {MIN_DEPOSIT_PUSD} pUSD per deposit.</>}
          actions={!recoveryOnly && gasless ? <Badge variant="default">Gasless</Badge> : undefined}
        />
        )}
        {recoveryOnly && <div role="status" className="mb-4 rounded-xl border border-amber-300/20 bg-amber-300/[0.05] px-4 py-3 text-sm text-amber-100">Trading access is unavailable for this account. Deposits are disabled; you can withdraw available funds.</div>}

        {compact ? (
          <div className="mb-4 flex items-center justify-between gap-2 text-xs text-text-muted">
            <div>Perps equity<p className="mt-1 text-xl font-semibold tabular-nums text-white">{wallet ? usd(balance) : '—'}</p></div>
            {polymarketWallet && <div className="text-right">Polymarket wallet<p className="mt-1 font-mono text-sm text-white" title={polymarketWallet}>{polymarketWallet.slice(0, 6)}…{polymarketWallet.slice(-4)}</p></div>}
          </div>
        ) : (<>
        {polymarketWallet && (
          <p className="mb-3 text-xs text-text-dim">
            Funding Polymarket wallet <span className="font-mono text-text-muted" title={polymarketWallet}>{polymarketWallet.slice(0, 6)}…{polymarketWallet.slice(-4)}</span>
            {token && polymarketWallet.toLowerCase() !== token.toLowerCase() && <> · signed by <span className="font-mono text-text-muted" title={token}>{token.slice(0, 6)}…{token.slice(-4)}</span></>}
          </p>
        )}

        <div className="mb-4">
          <WalletBalance
            balance={wallet ? balance : null}
            parts={breakdown}
            walletPusd={polymarketWallet ? (walletPusd.value != null ? Number(fromBaseUnits(walletPusd.value, PUSD_DECIMALS)) : null) : undefined}
            walletPusdLoading={!!polymarketWallet && walletPusd.value == null && !walletPusd.failed}
            walletPusdFailed={walletPusd.failed}
          />
        </div>

        </>)}
        {fundingSessionReady && (!polymarketWallet || (betaStatus !== 'active' && !recoveryOnly)) && (
          <p role="status" className="mb-3 text-sm text-amber-200">{betaStatus === 'error' ? 'Could not verify account access. Reconnect before transferring.' : 'Verifying wallet and account access…'}</p>
        )}
        {!fundingSessionReady && (
          <div role="status" className="mb-4 flex items-start gap-3 rounded-[var(--radius-control)] border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3">
            <Clock aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-amber-300" />
            <p className="text-sm text-amber-200/90">Your trading session is still opening. Deposit and withdraw unlock once it is active.</p>
          </div>
        )}
        {fundingSessionReady && !fundingStorageReady && (
          <div role="alert" className="mb-4 flex items-start gap-3 rounded-[var(--radius-control)] border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3">
            <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-amber-300" />
            <p className="text-sm text-amber-100/90">Funding is paused because this browser cannot save transaction recovery records. Allow site storage for PerpsX and reload before transferring funds.</p>
          </div>
        )}
        {fundingSessionReady && fundingStorageReady && fundingCloudStatus !== 'on' && (
          <div role={fundingCloudStatus === 'loading' ? 'status' : 'alert'} className="mb-4 flex items-start gap-3 rounded-[var(--radius-control)] border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3">
            <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-amber-300" />
            <div className="min-w-0 text-sm text-amber-100/90">
              <p className="font-medium">Funding recovery history is {fundingCloudStatus === 'loading' ? 'connecting' : 'unavailable'}.</p>
              <p className="mt-1 text-amber-100/70">Deposits and withdrawals stay paused until PerpsX can save this account’s recovery record. Refresh the page or sign in again, then retry. No transfer has started.</p>
            </div>
          </div>
        )}

        {/* Deposit / withdraw in one card. */}
        <div className={compact ? 'mb-4' : 'mb-4 rounded-xl border border-border bg-surface'}>
          <div className={compact ? 'rounded-lg bg-surface-2 p-1' : 'border-b border-border p-2'}>
            <div role="group" aria-label="Transfer direction" className="grid grid-cols-2 gap-1">
              {(['deposit', 'withdraw'] as const).filter((m) => !recoveryOnly || m === 'withdraw').map((m) => (
                <button key={m} type="button" disabled={loading} aria-pressed={mode === m} onClick={() => { setMode(m); setReviewedWithdrawal(null); setReceipt(null); setRetryAction(null); if (!uncertainAction) setLastError(null); }}
                  className={clsx(
                    'flex items-center justify-center gap-2 rounded-md py-2.5 text-sm font-medium transition-all focus-ring',
                    mode === m ? 'bg-white/[0.08] text-brand shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]' : 'text-text-muted hover:text-white hover:bg-white/[0.04]',
                  )}>
                  {m === 'deposit' ? <ArrowDownLeft aria-hidden="true" size={15} /> : <ArrowUpRight aria-hidden="true" size={15} />}
                  {m === 'deposit' ? 'Deposit' : 'Withdraw'}
                </button>
              ))}
            </div>
          </div>
          <fieldset disabled={loading} className={compact ? 'min-w-0 pt-4' : 'min-w-0 p-5 sm:p-6'}>
            {mode === 'deposit' && fundingOps.some(op => op.kind === 'deposit' && op.stage === 'in-wallet' && !op.needsCheck) && (
              <button type="button" onClick={() => activity.current?.focus()} className="mb-4 block rounded-md bg-brand/10 p-3 text-sm text-brand">Transfer received · Review your Perps deposit ↓</button>
            )}
            {mode === 'deposit' ? (
              <>
                <MethodSwitch label="Deposit from" value={cryptoSource} onChange={(v) => setCryptoSource(v as typeof cryptoSource)} options={[
                  { id: 'wallet', label: 'Polymarket wallet' },
                  { id: 'connected', label: 'Connected wallet' },
                  { id: 'transfer', label: 'Exchange / QR' },
                  ...(flags.cardOnramp ? [{ id: 'card', label: 'Buy with card' }] : []),
                ]} />
                {cryptoSource === 'transfer' ? (
                  bridgeAssets.error ? <BridgeUnavailable message={bridgeAssets.error} onRetry={() => void bridgeAssets.reload()} />
                  : !polymarketWallet || bridgeAssets.chains.length === 0 ? <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
                  : <BridgeDeposit key={`transfer-address:${polymarketWallet}`} mode="address" chains={bridgeAssets.chains} assetsRevalidate={bridgeAssets.revalidate}
                      polymarketWallet={polymarketWallet} deps={fundingDeps} evmWallet={evmWallet} disabled={!fundingReady}
                      existing={fundingOps.filter((o): o is DepositOp => o.kind === 'deposit')} />
                ) : (
                  <>
                    {cryptoSource === 'card' ? <CardOnramp onDone={() => { setCryptoSource('connected'); setCardHandoff((n) => n + 1); }} /> : cryptoSource === 'connected' ? (
                      bridgeAssets.error ? <BridgeUnavailable message={bridgeAssets.error} onRetry={() => void bridgeAssets.reload()} />
                      : !polymarketWallet || bridgeAssets.chains.length === 0 ? <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
                      : <BridgeDeposit key={`connected-wallet:${polymarketWallet}:${cardHandoff}`} mode="connected" chains={bridgeAssets.chains} assetsRevalidate={bridgeAssets.revalidate}
                          preferredChainId={cardHandoff > 0 ? '137' : undefined}
                          preferredAssetSymbol={cardHandoff > 0 ? 'USDC' : undefined}
                          polymarketWallet={polymarketWallet} deps={fundingDeps} evmWallet={evmWallet} disabled={!fundingReady}
                          existing={fundingOps.filter((o): o is DepositOp => o.kind === 'deposit')} />
                    ) : (<>
                <Input label="Amount" type="text" inputMode="decimal" placeholder="0.00" className="!h-14 !text-2xl font-medium" min={MIN_DEPOSIT_PUSD} suffix="pUSD"
                  value={depositAmt} onChange={(e) => setDepositAmt(e.target.value)}
                  aria-invalid={depositAmt !== '' && !directDepositFitsBalance} />
                {depositAmt && (directDepositBase == null || Number(depositAmt) < MIN_DEPOSIT_PUSD) && <p role="status" className="mt-2 text-xs text-amber-200">Minimum {MIN_DEPOSIT_PUSD} pUSD. Use up to {PUSD_DECIMALS} decimals.</p>}
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {[50, 100, 500, 1000].map((v) => (
                    <button key={v} type="button" onClick={() => setDepositAmt(String(v))}
                      className={clsx('rounded-[calc(var(--radius-control)-4px)] border px-1 py-2 text-xs font-medium tabular-nums transition-colors focus-ring',
                        depositAmt === String(v) ? 'border-brand/40 bg-brand/10 text-brand' : 'border-border text-text-muted hover:text-white hover:border-border-hover')}>
                      {v.toLocaleString()}
                    </button>
                  ))}
                </div>
                <dl className="mt-5 space-y-2 rounded-[var(--radius-control)] border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs">
                  <div className="flex justify-between"><dt className="text-text-muted">Minimum</dt><dd className="tabular-nums">{MIN_DEPOSIT_PUSD} pUSD</dd></div>
                  <div className="flex justify-between"><dt className="text-text-muted">Source</dt><dd>Your Polymarket wallet</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-text-muted">Available pUSD</dt><dd className="flex items-center gap-2 tabular-nums"><span>{walletPusd.value != null ? `${Number(fromBaseUnits(walletPusd.value, PUSD_DECIMALS)).toLocaleString(undefined, { maximumFractionDigits: 2 })} pUSD` : walletPusd.failed ? 'Unavailable' : 'Checking…'}</span><button type="button" onClick={walletPusd.refresh} className="text-text-dim underline underline-offset-2 hover:text-white">Refresh</button></dd></div>
                  <div className="flex justify-between"><dt className="text-text-muted">Network fee</dt><dd>{gasless ? 'Covered by relayer' : 'Polygon gas, paid by you'}</dd></div>
                </dl>
                {selfCustodyAccount && !gasless && (
                  <div role={lowPolBalance ? 'alert' : 'status'} className={clsx('mt-3 rounded-[var(--radius-control)] border px-3.5 py-3 text-xs',
                    lowPolBalance ? 'border-amber-400/25 bg-amber-400/[0.05] text-amber-100/90' : 'border-white/[0.07] text-text-muted')}>
                    <p>Depositing from this wallet is a Polygon transaction and uses POL for network gas. Trading and withdrawals do not need gas.</p>
                    {pol != null && <p className="mt-1.5">Polygon balance: <span className="font-data tabular-nums text-white">{Number(formatEther(pol)).toLocaleString(undefined, { maximumFractionDigits: 4 })} POL</span>{lowPolBalance && ' · Add POL before depositing from this wallet.'}</p>}
                    <a className="mt-2 inline-flex min-h-11 items-center underline underline-offset-4 hover:text-white" href="https://polymarket.com?via=perpsxdex" target="_blank" rel="noopener noreferrer">Create or finish your Polymarket account ↗</a>
                  </div>
                )}
                <Button className="mt-5 w-full" size="lg" disabled={loading || !fundingReady || uncertainAction === 'deposit' || !directDepositFitsBalance} onClick={() => void handleDeposit()}>
                  {busyAction === 'deposit' ? (status ?? 'Depositing…') : <><ArrowDownLeft aria-hidden="true" size={16} />Deposit to Perps</>}
                </Button>
                {walletPusd.value == null && <p role="status" className="mt-2 text-xs text-text-muted">A current Polymarket-wallet pUSD balance is required before signing.</p>}
                {walletPusd.value != null && directDepositBase != null && directDepositBase > walletPusd.value && <p role="status" className="mt-2 text-xs text-amber-200/90">This amount is higher than your available Polymarket-wallet pUSD.</p>}
                    </>)}
                  </>
                )}
              </>
            ) : (
              <>
                <MethodSwitch label="Withdraw to" value={withdrawDest} onChange={(v) => setWithdrawDest(v as typeof withdrawDest)} options={[
                  { id: 'wallet', label: 'Polymarket wallet' },
                  { id: 'external', label: 'Another network' },
                ]} />
                {inMargin > 0 && <p role="status" className="mb-3 text-xs text-amber-200">Withdrawing reduces your margin buffer and can increase liquidation risk. Check your positions before confirming.</p>}
                {withdrawDest === 'external' ? (
                  bridgeAssets.error ? <BridgeUnavailable message={bridgeAssets.error} onRetry={() => void bridgeAssets.reload()} />
                  : !polymarketWallet || bridgeAssets.chains.length === 0 ? <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
                  : <WithdrawExternal key={`withdraw-external:${polymarketWallet}`} chains={bridgeAssets.chains} assetsRevalidate={bridgeAssets.revalidate} polymarketWallet={polymarketWallet}
                      deps={fundingDeps} withdrawable={withdrawable} disabled={!fundingReady || !!uncertainAction} />
                ) : (<>
                <Input label="Amount" type="text" inputMode="decimal" placeholder="0.00" className="!h-14 !text-2xl font-medium" min={0} suffix="pUSD"
                  value={withdrawAmt} onChange={(e) => setWithdrawAmt(e.target.value)}
                  aria-invalid={withdrawAmt !== '' && !withdrawValid}
                  hint={withdrawAmt && !withdrawValid ? (Number(withdrawAmt) > withdrawable ? 'Amount exceeds your withdrawable balance.' : `Enter a positive amount with up to ${PUSD_DECIMALS} decimal places.`) : undefined} />
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {[0.25, 0.5, 0.75, 1].map((f) => (
                    <button key={f} type="button" disabled={withdrawable <= 0}
                      onClick={() => setWithdrawAmt((Math.floor(withdrawable * f * 100) / 100).toString())}
                      className="rounded-[calc(var(--radius-control)-4px)] border border-border px-1 py-2 text-xs font-medium text-text-muted transition-colors hover:text-white hover:border-border-hover disabled:opacity-40 focus-ring">
                      {f === 1 ? 'Max' : `${f * 100}%`}
                    </button>
                  ))}
                </div>
                <dl className="mt-5 space-y-2 rounded-[var(--radius-control)] border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs">
                  <div className="flex justify-between"><dt className="text-text-muted">Withdrawable</dt><dd className="tabular-nums">{usd(withdrawable)}</dd></div>
                  <div className="flex justify-between"><dt className="text-text-muted">Destination</dt><dd>Your Polymarket wallet</dd></div>
                  <div className="flex justify-between"><dt className="text-text-muted">Network fee</dt><dd>{gasless ? 'Covered by relayer' : 'Polygon gas, paid by you'}</dd></div>
                </dl>
                {reviewing && <p role="status" className="mt-3 break-all text-xs text-text-muted">Send {withdrawAmt} pUSD to your Polygon wallet {polymarketWallet}. Check the address before signing.</p>}
                <Button className="mt-5 w-full" size="lg" disabled={loading || !fundingReady || !withdrawValid || uncertainAction === 'withdraw'} onClick={() => {
                  if (!reviewing) { setReviewedWithdrawal(withdrawalKey); return; }
                  setReviewedWithdrawal(null);
                  void handleWithdraw();
                }}>
                  {busyAction === 'withdraw' ? (status ?? 'Withdrawing…') : reviewing ? `Confirm withdrawal · ${withdrawAmt} pUSD` : 'Review withdrawal'}
                </Button>
                </>)}
              </>
            )}
            {receipt && <p role="status" className="mt-3 text-sm text-text-muted">{receipt}</p>}
            {status && !lastError && (
              <p aria-live="polite" className="mt-3 flex items-center justify-center gap-2 text-xs text-text-muted">
                <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />{status}
              </p>
            )}
          </fieldset>
        </div>

        {fundingOps.length > 0 && (
          <Card className="mb-4 !p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 ref={activity} tabIndex={-1} id="transfer-activity" className="text-sm font-semibold">Transfer activity</h2>
              <span role="status" className={clsx('text-[11px]', fundingCloudStatus === 'on' ? 'text-text-dim' : fundingCloudStatus === 'error' ? 'text-amber-300' : 'text-text-dim')}>
                {fundingCloudStatus === 'on' ? 'Account history synced · provider status is rechecked before continuing'
                  : fundingCloudStatus === 'loading' ? 'Syncing account history…'
                    : fundingCloudStatus === 'signed-out' ? 'Cross-device history needs account sign-in'
                      : fundingCloudStatus === 'unavailable' ? 'Cross-device history is unavailable · this device still tracks locally'
                        : 'History sync needs retry · this device still tracks locally'}
              </span>
            </div>
            <ul className="space-y-3 p-3">
              {fundingOps.map((op) => <OperationCard key={op.id} op={op} deps={fundingDeps} walletPusd={walletPusd.value} onPerpsUpdate={refreshPerpsFunding} />)}
            </ul>
          </Card>
        )}

        {lastError && (
          <div role="alert" className="mb-4 flex flex-col gap-3 rounded-[var(--radius-control)] border border-red/30 bg-red/[0.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-sm text-red"><AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />{lastError}</p>
            {uncertainAction && (
              <Button size="sm" variant="secondary" loading={loading} disabled={!fundingReady}
                onClick={async () => {
                  if (!account.token) return;
                  setLoading(true);
                  try {
                    const result = await fundingApi.checkDirectFundingStatus(account.token, uncertainAction);
                    if (result === 'confirmed') {
                      setLastError('The previous request is confirmed. Your Activity and balance have been refreshed.');
                      setUncertainAction(null);
                      await refresh();
                      await loadLedger();
                    } else if (result === 'failed') {
                      setLastError('The previous withdrawal failed and was credited back. Review Activity before submitting another withdrawal.');
                      setUncertainAction(null);
                      await refresh();
                      await loadLedger();
                    } else {
                      setLastError(result === 'removed'
                        ? 'The transaction was removed or reorganized. Its outcome is still unresolved; do not submit another transfer.'
                        : result === 'pending'
                          ? 'The previous request is still pending. No new transfer was submitted.'
                          : 'No matching record is visible yet. No new transfer was submitted; check again later or contact support.');
                    }
                  } catch (e) {
                    setLastError(e instanceof Error ? `Could not check status: ${e.message}` : 'Could not check status. No new transfer was submitted.');
                  } finally { setLoading(false); }
                }}>Check status</Button>
            )}
            {!uncertainAction && retryAction && (
              <Button size="sm" variant="secondary" disabled={loading || !fundingReady}
                onClick={() => { setMode(retryAction); setLastError(null); setRetryAction(null); }}>
                Review {retryAction}
              </Button>
            )}
          </div>
        )}

        <details open={!compact || ledger.some(e => e.status === 'pending' || e.status === 'submitted')}>
          <summary className="cursor-pointer border-t border-border py-3 text-sm text-text-muted hover:text-white focus-ring">Wallet activity</summary>
        <Card padding={false}>
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              Activity
              {ledger.some((e) => e.status === 'pending' || e.status === 'submitted') && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2 py-0.5 text-micro font-medium text-amber-300">
                  <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />Pending
                </span>
              )}
            </h2>
            {flags.csvExport && ledger.length > 0 && (
              <Button variant="ghost" size="sm" onClick={exportLedger}><Download aria-hidden="true" size={14} />Export CSV</Button>
            )}
          </div>
          <div className="max-h-[28rem] overflow-y-auto">
            {ledgerLoading ? (
              <div className="space-y-2 p-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
            ) : ledger.length === 0 ? (
              <EmptyState icon={Wallet} title="No wallet activity yet" description="Deposit pUSD to fund your first position." />
            ) : (
              <ul className="divide-y divide-border">
                {ledger.map((entry) => {
                  const incoming = entry.amount >= 0;
                  return (
                    <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/[0.02]">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full border',
                          incoming ? 'border-green/25 bg-green/10 text-green' : 'border-white/[0.1] bg-white/[0.04] text-text-muted')}>
                          {incoming ? <ArrowDownLeft aria-hidden="true" size={15} /> : <ArrowUpRight aria-hidden="true" size={15} />}
                        </span>
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 text-sm font-medium capitalize">{entry.type}{statusBadge(entry.status)}</p>
                          <p className="truncate text-xs text-text-dim">
                            {entry.description}{entry.description ? ' · ' : ''}<span title={new Date(entry.timestamp).toLocaleString()}>{timeAgo(entry.timestamp)}</span>
                          </p>
                        </div>
                      </div>
                      <span className={clsx('shrink-0 font-data text-sm font-medium tabular-nums', incoming ? 'text-green' : 'text-white')}>
                        {signedUsd(entry.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
        </details>
      </div>
    </AccountPageGate>
  );
}
