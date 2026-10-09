'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { downloadCsv } from '@/lib/csv';
import { getFeatureFlags } from '@/lib/feature-flags';
import { useAccountData } from '@/hooks/use-account-data';
import { AccountPageGate } from '@/components/account-page-gate';
import { Button } from '@/components/ui';
import { Card, Input, Badge, PageHeader, EmptyState, Skeleton } from '@/components/ui';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Clock, Download, Wallet } from 'lucide-react';
import { signedUsd, timeAgo, usd } from '@/lib/format-account';
import { MIN_DEPOSIT_PUSD } from '@/lib/polymarket/funding';
import { isGaslessEnabled } from '@/lib/polymarket/relayer-auth';
import type { LedgerEntry } from '@polyperp/shared';


function statusBadge(status?: LedgerEntry['status']) {
  if (!status || status === 'confirmed') return null;
  const variant = status === 'pending' || status === 'submitted' ? 'default' : 'red';
  return <Badge variant={variant}>{status}</Badge>;
}

export default function WalletPage() {
  const account = useAccountData(15_000);
  const { wallet, refresh, canTrade, token } = account;
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [depositAmt, setDepositAmt] = useState('100');
  const [withdrawAmt, setWithdrawAmt] = useState('50');
  const [loading, setLoading] = useState(false);
  // Which action is in flight, so only that button shows progress.
  const [busyAction, setBusyAction] = useState<'deposit' | 'withdraw' | null>(null);
  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [status, setStatus] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [retryAction, setRetryAction] = useState<'deposit' | 'withdraw' | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [gasless, setGasless] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const flags = getFeatureFlags();

  const fundingReady = !!token && canTrade;

  useEffect(() => {
    void isGaslessEnabled().then(setGasless);
  }, []);

  const loadLedger = useCallback(async () => {
    if (!account.token || !account.canTrade) return;
    try {
      setLedger(await api.getLedger(account.token));
    } catch {
      setLedger([]);
    } finally {
      setLedgerLoading(false);
    }
  }, [account.token, account.canTrade]);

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
    if (!account.token || !fundingReady) {
      pushToast('Wait for your trading session before depositing', 'error');
      return;
    }
    const amount = parseFloat(depositAmt);
    if (!(amount >= MIN_DEPOSIT_PUSD)) {
      pushToast(`Minimum deposit is ${MIN_DEPOSIT_PUSD} pUSD`, 'error');
      return;
    }
    setLoading(true);
    setBusyAction('deposit');
    setLastError(null);
    setRetryAction(null);
    setStatus('Approving…');
    try {
      await api.deposit(account.token, amount, setStatus);
      await refresh();
      await loadLedger();
      setStatus('Deposit complete');
      pushToast('Deposit credited to Perps', 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Deposit failed';
      setLastError(msg);
      setRetryAction('deposit');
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
    if (!(amount > 0)) {
      pushToast('Enter a valid withdraw amount', 'error');
      return;
    }
    setLoading(true);
    setBusyAction('withdraw');
    setLastError(null);
    setRetryAction(null);
    setStatus('Withdrawing…');
    try {
      await api.withdraw(account.token, amount, setStatus);
      await refresh();
      await loadLedger();
      setStatus(null);
      pushToast('Withdrawal submitted', 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Withdraw failed';
      setLastError(msg);
      setRetryAction('withdraw');
      setStatus(null);
      pushToast(msg, 'error');
    }
    setLoading(false);
    setBusyAction(null);
  };

  const balance = wallet?.balancePusd ?? 0;
  const withdrawable = wallet?.withdrawable ?? wallet?.availableBalance ?? 0;
  const inMargin = wallet?.marginUsed ?? 0;
  // What is neither withdrawable nor posted as margin: held back by the open-position floor.
  const reserved = Math.max(0, balance - withdrawable - inMargin);
  const breakdown = [
    { label: 'Withdrawable', value: withdrawable, hint: 'Free to move out now', bar: 'bg-brand' },
    { label: 'In margin', value: inMargin, hint: 'Backing open positions', bar: 'bg-[#7cc4ff]' },
    { label: 'Reserved', value: reserved, hint: 'Held by the open-position floor', bar: 'bg-white/25' },
  ];

  const exportLedger = () => {
    downloadCsv(
      `perpsx-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
      ['id', 'type', 'amount', 'status', 'description', 'timestamp'],
      ledger.map((e) => [e.id, e.type, e.amount, e.status ?? '', e.description, e.timestamp]),
    );
  };

  return (
    <AccountPageGate state={account}>
      <div className="max-w-[880px] mx-auto px-4 py-8 pb-24 md:pb-8 animate-fade-in">
        <PageHeader
          eyebrow="Account"
          title="Wallet"
          description={<>Move pUSD collateral in and out of Polymarket Perps. Minimum {MIN_DEPOSIT_PUSD} pUSD per deposit.</>}
          actions={gasless ? <Badge variant="default">Gasless</Badge> : undefined}
        />

        {/* Balance hero with a breakdown of where the collateral sits. */}
        <Card className="relative mb-4 overflow-hidden !p-0">
          <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 h-64 w-64 rounded-full bg-brand/[0.07] blur-3xl" />
          <div className="relative p-5 sm:p-7">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-dim">Account value</p>
            <p className="mt-2 font-data text-4xl sm:text-5xl font-semibold tracking-[-0.03em] tabular-nums">
              {usd(balance)}<span className="ml-2 text-base font-medium text-text-dim">pUSD</span>
            </p>
            <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
              {breakdown.map((b) => b.value > 0 && (
                <div key={b.label} className={clsx('h-full transition-[width] duration-700', b.bar)} style={{ width: `${(b.value / Math.max(balance, 1e-9)) * 100}%` }} />
              ))}
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {breakdown.map((b) => (
                <div key={b.label} className="flex items-start gap-2.5">
                  <span aria-hidden className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', b.bar)} />
                  <div>
                    <dt className="text-xs text-text-muted">{b.label}</dt>
                    <dd className="font-data text-sm font-medium tabular-nums">{usd(b.value)}</dd>
                    <p className="text-micro text-text-dim">{b.hint}</p>
                  </div>
                </div>
              ))}
            </dl>
          </div>
        </Card>

        {!fundingReady && (
          <div role="status" className="mb-4 flex items-start gap-3 rounded-[var(--radius-control)] border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3">
            <Clock aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-amber-300" />
            <p className="text-sm text-amber-200/90">Your trading session is still opening. Deposit and withdraw unlock once it is active.</p>
          </div>
        )}

        {/* Deposit / withdraw in one card. */}
        <Card className="mb-4 !p-0">
          <div className="border-b border-border p-2">
            <div role="tablist" aria-label="Transfer direction" className="grid grid-cols-2 gap-1">
              {(['deposit', 'withdraw'] as const).map((m) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                  className={clsx(
                    'flex items-center justify-center gap-2 rounded-[calc(var(--radius-panel)-8px)] py-2.5 text-sm font-medium transition-all focus-ring',
                    mode === m ? 'bg-white/[0.08] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]' : 'text-text-muted hover:text-white hover:bg-white/[0.04]',
                  )}>
                  {m === 'deposit' ? <ArrowDownLeft aria-hidden="true" size={15} /> : <ArrowUpRight aria-hidden="true" size={15} />}
                  {m === 'deposit' ? 'Deposit' : 'Withdraw'}
                </button>
              ))}
            </div>
          </div>
          <div className="p-5 sm:p-6">
            {mode === 'deposit' ? (
              <>
                <Input label="Amount" type="number" inputMode="decimal" min={MIN_DEPOSIT_PUSD} suffix="pUSD"
                  value={depositAmt} onChange={(e) => setDepositAmt(e.target.value)}
                  aria-invalid={depositAmt !== '' && !(parseFloat(depositAmt) >= MIN_DEPOSIT_PUSD)} />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {[50, 100, 500, 1000].map((v) => (
                    <button key={v} type="button" onClick={() => setDepositAmt(String(v))}
                      className={clsx('rounded-[calc(var(--radius-control)-4px)] border px-3 py-1 text-xs font-medium tabular-nums transition-colors focus-ring',
                        depositAmt === String(v) ? 'border-brand/40 bg-brand/10 text-brand' : 'border-border text-text-muted hover:text-white hover:border-border-hover')}>
                      {v.toLocaleString()}
                    </button>
                  ))}
                </div>
                <dl className="mt-5 space-y-2 rounded-[var(--radius-control)] border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs">
                  <div className="flex justify-between"><dt className="text-text-muted">Minimum</dt><dd className="tabular-nums">{MIN_DEPOSIT_PUSD} pUSD</dd></div>
                  <div className="flex justify-between"><dt className="text-text-muted">Source</dt><dd>Your Polymarket wallet</dd></div>
                  <div className="flex justify-between"><dt className="text-text-muted">Network fee</dt><dd>{gasless ? 'Covered by relayer' : 'Polygon gas, paid by you'}</dd></div>
                </dl>
                <Button className="mt-5 w-full" size="lg" disabled={loading || !fundingReady} onClick={() => void handleDeposit()}>
                  {busyAction === 'deposit' ? (status ?? 'Depositing…') : <><ArrowDownLeft aria-hidden="true" size={16} />Deposit {depositAmt ? `${depositAmt} pUSD` : ''}</>}
                </Button>
              </>
            ) : (
              <>
                <Input label="Amount" type="number" inputMode="decimal" min={0} suffix="pUSD"
                  value={withdrawAmt} onChange={(e) => setWithdrawAmt(e.target.value)}
                  aria-invalid={withdrawAmt !== '' && (!(parseFloat(withdrawAmt) > 0) || parseFloat(withdrawAmt) > withdrawable)}
                  hint={`Up to ${usd(withdrawable)} is withdrawable right now.`} />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {[0.25, 0.5, 0.75, 1].map((f) => (
                    <button key={f} type="button" disabled={withdrawable <= 0}
                      onClick={() => setWithdrawAmt((Math.floor(withdrawable * f * 100) / 100).toString())}
                      className="rounded-[calc(var(--radius-control)-4px)] border border-border px-3 py-1 text-xs font-medium text-text-muted transition-colors hover:text-white hover:border-border-hover disabled:opacity-40 focus-ring">
                      {f === 1 ? 'Max' : `${f * 100}%`}
                    </button>
                  ))}
                </div>
                <dl className="mt-5 space-y-2 rounded-[var(--radius-control)] border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs">
                  <div className="flex justify-between"><dt className="text-text-muted">Withdrawable</dt><dd className="tabular-nums">{usd(withdrawable)}</dd></div>
                  <div className="flex justify-between"><dt className="text-text-muted">Destination</dt><dd>Your Polymarket wallet</dd></div>
                  <div className="flex justify-between"><dt className="text-text-muted">Network fee</dt><dd>{gasless ? 'Covered by relayer' : 'Polygon gas, paid by you'}</dd></div>
                </dl>
                <Button variant="secondary" className="mt-5 w-full" size="lg" disabled={loading || !fundingReady} onClick={() => void handleWithdraw()}>
                  {busyAction === 'withdraw' ? (status ?? 'Withdrawing…') : <><ArrowUpRight aria-hidden="true" size={16} />Withdraw {withdrawAmt ? `${withdrawAmt} pUSD` : ''}</>}
                </Button>
              </>
            )}
            {status && !lastError && (
              <p aria-live="polite" className="mt-3 flex items-center justify-center gap-2 text-xs text-text-muted">
                <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />{status}
              </p>
            )}
          </div>
        </Card>

        {lastError && (
          <div role="alert" className="mb-4 flex flex-col gap-3 rounded-[var(--radius-control)] border border-red/30 bg-red/[0.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-sm text-red"><AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />{lastError}</p>
            {retryAction && (
              <Button size="sm" variant="secondary" disabled={loading || !fundingReady}
                onClick={() => void (retryAction === 'deposit' ? handleDeposit() : handleWithdraw())}>
                Retry {retryAction}
              </Button>
            )}
          </div>
        )}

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
      </div>
    </AccountPageGate>
  );
}
