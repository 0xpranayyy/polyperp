'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { useTradingSession } from '@/hooks/use-trading-session';

/** 0x1234…cdef */
function shortAddress(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

/** Human label for the SDK's wallet classification. */
function walletTypeLabel(type: string | null) {
  switch (String(type).toUpperCase()) {
    case 'DEPOSIT_WALLET': return 'Deposit Wallet';
    case 'SAFE': return 'Poly Safe';
    case 'PROXY': return 'Poly Proxy';
    case 'EOA': return 'EOA';
    default: return type ?? '';
  }
}

function fmtExpiry(ms: number) {
  const diff = ms - Date.now();
  if (diff <= 0) return 'Expired';
  const days = Math.floor(diff / 86400000);
  if (days >= 1) return `${days}d`;
  const hrs = Math.floor(diff / 3600000);
  if (hrs >= 1) return `${hrs}h`;
  const mins = Math.max(1, Math.floor(diff / 60000));
  return `${mins}m`;
}

export function SessionIndicator({ compact = false }: { compact?: boolean }) {
  const { token } = useStore(useShallow((s) => ({ token: s.token })));
  const {
    connected, expired, nearExpiry, expiresAt, renewing, renew, proxy,
    walletReady, walletLoading, accountWallet, signer, walletType, restoreState, sessionOpenPending,
  } = useTradingSession();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  if (!token || !mounted) return null;

  const restoring = restoreState === 'restoring';
  const needsAction = !restoring && (expired || nearExpiry || !connected);
  const ok = connected && !nearExpiry;

  // The Polymarket account this session trades as. Shown so a user can confirm
  // it matches the account they hold on polymarket.com before funding it.
  const accountTitle = accountWallet
    ? [
        `Polymarket account ${accountWallet}${walletType ? ` (${walletTypeLabel(walletType)})` : ''}`,
        signer ? `Signer ${signer}` : null,
        proxy ? `Session proxy ${proxy}` : null,
      ].filter(Boolean).join('\n')
    : (proxy ? `Session proxy ${proxy}` : undefined);

  if (compact) {
    return (
      <div className="flex items-center gap-1">
        <div
          className={clsx(
            'flex items-center gap-1.5 px-2 py-1 rounded-full border text-micro uppercase tracking-wider',
            ok ? 'border-green/30 bg-green/5 text-green' : 'border-amber-500/30 bg-amber-500/5 text-amber-400',
          )}
          title={accountTitle}
        >
          <span className={clsx('w-1.5 h-1.5 rounded-full shrink-0', ok ? 'bg-green' : 'bg-amber-400')} />
          <span className="hidden sm:inline">
            {restoring ? 'Restoring session' : restoreState === 'timed_out' ? 'Session check slow' : expired ? 'Expired' : !connected ? restoreState === 'failed' ? 'Session unavailable' : 'Approval needed' : nearExpiry ? fmtExpiry(expiresAt!) : `Session · ${fmtExpiry(expiresAt!)}`}
          </span>
        </div>
        {needsAction && (
          <button
            type="button"
            onClick={() => void renew()}
            disabled={renewing || sessionOpenPending || walletLoading || !walletReady}
            className="px-2 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 text-micro uppercase tracking-wider hover:bg-amber-500/20 disabled:opacity-50"
          >
            {sessionOpenPending ? 'Waiting…' : renewing ? '…' : restoreState === 'failed' || restoreState === 'timed_out' ? 'Retry' : !connected || expired ? 'Approve' : 'Renew'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="hidden sm:flex items-center gap-1.5">
      <div
        className={clsx(
          'flex items-center gap-2 px-2.5 py-1 rounded-full border text-micro uppercase tracking-wider',
          ok ? 'border-green/30 bg-green/5 text-green' : 'border-amber-500/30 bg-amber-500/5 text-amber-400',
        )}
        title={accountTitle}
      >
        <span className={clsx('w-1.5 h-1.5 rounded-full shrink-0', ok ? 'bg-green' : 'bg-amber-400')} />
        {restoring
          ? 'Restoring session…'
          : restoreState === 'timed_out'
            ? 'Session check is taking longer than usual'
          : expired
            ? 'Expired'
            : !connected
              ? restoreState === 'failed' ? 'Session unavailable' : 'Approval needed'
          : nearExpiry
            ? `Expiring · ${fmtExpiry(expiresAt!)}`
            : `Session · ${fmtExpiry(expiresAt!)}`}
      </div>
      {accountWallet && (
        <div
          className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border bg-surface-2/40 text-micro uppercase tracking-wider text-muted"
          title={accountTitle}
        >
          <span className="text-text-2">{shortAddress(accountWallet)}</span>
          {walletType && <span className="opacity-60">{walletTypeLabel(walletType)}</span>}
        </div>
      )}
      {needsAction && (
        <button
          type="button"
          onClick={() => void renew()}
          disabled={renewing || sessionOpenPending || walletLoading || !walletReady}
          className="px-2.5 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 text-micro uppercase tracking-wider hover:bg-amber-500/20 disabled:opacity-50"
        >
          {sessionOpenPending ? 'Still checking…' : renewing ? 'Working…' : walletLoading ? 'Wallet…' : restoreState === 'failed' || restoreState === 'timed_out' ? 'Retry session check' : !connected || expired ? 'Approve session' : 'Renew'}
        </button>
      )}
    </div>
  );
}
