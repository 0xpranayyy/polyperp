'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { downloadCsv } from '@/lib/csv';
import { getFeatureFlags } from '@/lib/feature-flags';
import { Button } from '@/components/ui/button';
import { Card, Stat, Input, Badge } from '@/components/ui/card';
import type { LedgerEntry } from '@polyperp/shared';

const MIN_DEPOSIT = 10;

function statusBadge(status?: LedgerEntry['status']) {
  if (!status || status === 'confirmed') return null;
  const variant = status === 'pending' || status === 'submitted' ? 'default' : 'red';
  return <Badge variant={variant}>{status}</Badge>;
}

export default function WalletPage() {
  const router = useRouter();
  const { token, wallet, refreshWallet } = useStore();
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [depositAmt, setDepositAmt] = useState('100');
  const [withdrawAmt, setWithdrawAmt] = useState('50');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [retryAction, setRetryAction] = useState<'deposit' | 'withdraw' | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const flags = getFeatureFlags();

  const loadLedger = useCallback(async () => {
    if (!token) return;
    try {
      setLedger(await api.getLedger(token));
    } catch {
      setLedger([]);
    }
  }, [token]);

  useEffect(() => {
    if (!token) { router.push('/auth/login'); return; }
    refreshWallet();
    loadLedger();
  }, [token, refreshWallet, router, loadLedger]);

  useEffect(() => {
    const hasPending = ledger.some((e) => e.status === 'pending' || e.status === 'submitted');
    if (!token || !hasPending) {
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
      return;
    }
    pollRef.current = setInterval(() => {
      void loadLedger();
      void refreshWallet();
    }, 5000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [token, ledger, loadLedger, refreshWallet]);

  const handleDeposit = async () => {
    if (!token) return;
    const amount = parseFloat(depositAmt);
    if (!(amount >= MIN_DEPOSIT)) {
      pushToast(`Minimum deposit is ${MIN_DEPOSIT} pUSD`, 'error');
      return;
    }
    setLoading(true);
    setLastError(null);
    setRetryAction(null);
    setStatus('Setting up approvals…');
    try {
      await api.deposit(token, amount, setStatus);
      await refreshWallet();
      await loadLedger();
      setStatus('Deposit complete');
      pushToast('Deposit submitted', 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Deposit failed';
      setLastError(msg);
      setRetryAction('deposit');
      setStatus(null);
      pushToast(msg, 'error');
    }
    setLoading(false);
  };

  const handleWithdraw = async () => {
    if (!token) return;
    const amount = parseFloat(withdrawAmt);
    if (!(amount > 0)) {
      pushToast('Enter a valid withdraw amount', 'error');
      return;
    }
    setLoading(true);
    setLastError(null);
    setRetryAction(null);
    setStatus('Withdrawing…');
    try {
      await api.withdraw(token, amount, setStatus);
      await refreshWallet();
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
  };

  const exportLedger = () => {
    downloadCsv(
      `perpsx-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
      ['id', 'type', 'amount', 'status', 'description', 'timestamp'],
      ledger.map((e) => [e.id, e.type, e.amount, e.status ?? '', e.description, e.timestamp]),
    );
  };

  return (
    <div className="max-w-[800px] mx-auto px-4 py-8 pb-24 md:pb-8 animate-fade-in">
      <h1 className="text-2xl font-semibold mb-2">Wallet</h1>
      <p className="text-text-muted text-sm mb-8">Polymarket Perps on Polygon mainnet · pUSD collateral</p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-8">
        <Card className="gradient-border"><Stat label="Account value" value={`$${wallet?.balancePusd.toFixed(2) ?? '0.00'}`} sub="pUSD" /></Card>
        <Card><Stat label="Withdrawable" value={`$${wallet?.availableBalance.toFixed(2) ?? '0.00'}`} /></Card>
        <Card><Stat label="In margin" value={`$${wallet?.marginUsed.toFixed(2) ?? '0.00'}`} /></Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        <Card>
          <h3 className="text-sm font-medium mb-4">Deposit</h3>
          <Input label="Amount (pUSD)" type="number" value={depositAmt} onChange={(e) => setDepositAmt(e.target.value)} />
          <p className="text-xs text-text-dim mt-2">Min {MIN_DEPOSIT} pUSD · wallet pays gas (relayer keys stay server-side)</p>
          <Button className="w-full mt-4" disabled={loading} onClick={() => void handleDeposit()}>
            {loading && retryAction !== 'withdraw' ? (status ?? 'Depositing…') : 'Deposit to Polymarket'}
          </Button>
        </Card>
        <Card>
          <h3 className="text-sm font-medium mb-4">Withdraw</h3>
          <Input label="Amount (pUSD)" type="number" value={withdrawAmt} onChange={(e) => setWithdrawAmt(e.target.value)} />
          <p className="text-xs text-text-dim mt-2">Max withdrawable ${wallet?.availableBalance.toFixed(2) ?? '0.00'}</p>
          <Button variant="secondary" className="w-full mt-4" disabled={loading} onClick={() => void handleWithdraw()}>
            {loading && retryAction === 'withdraw' ? (status ?? 'Withdrawing…') : 'Withdraw'}
          </Button>
        </Card>
      </div>

      {lastError && (
        <Card className="mb-6 border-red/30 bg-red/5">
          <p className="text-sm text-red mb-3">{lastError}</p>
          {retryAction && (
            <Button
              size="sm"
              variant="secondary"
              disabled={loading}
              onClick={() => void (retryAction === 'deposit' ? handleDeposit() : handleWithdraw())}
            >
              Retry {retryAction}
            </Button>
          )}
        </Card>
      )}

      {status && !lastError && (
        <p className="text-xs text-text-muted mb-4 animate-pulse">{status}</p>
      )}

      <Card padding={false}>
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">Deposits & withdrawals</h3>
          <div className="flex items-center gap-2">
            {ledger.some((e) => e.status === 'pending') && (
              <span className="text-[10px] text-amber-400 uppercase tracking-wider animate-pulse">Polling status…</span>
            )}
            {flags.csvExport && ledger.length > 0 && (
              <Button variant="ghost" size="sm" onClick={exportLedger}>Export CSV</Button>
            )}
          </div>
        </div>
        <div className="divide-y divide-border max-h-96 overflow-y-auto">
          {ledger.length === 0 ? (
            <p className="px-4 py-8 text-sm text-text-muted text-center">No activity yet</p>
          ) : ledger.map((entry) => (
            <div key={entry.id} className="flex items-center justify-between px-4 py-3 hover:bg-surface-2/50">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm capitalize">{entry.type}</p>
                  {statusBadge(entry.status)}
                </div>
                <p className="text-xs text-text-dim">{entry.description}</p>
                <p className="text-xs text-text-dim">{new Date(entry.timestamp).toLocaleString()}</p>
              </div>
              <span className={clsx('text-sm tabular-nums font-medium', entry.amount >= 0 ? 'text-green' : 'text-red')}>
                {entry.amount >= 0 ? '+' : ''}${Math.abs(entry.amount).toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
