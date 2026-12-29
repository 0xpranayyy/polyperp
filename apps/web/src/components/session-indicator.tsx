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
    expiresAt, renewing, renew, proxy,
    walletReady, walletLoading, walletFailed, retryWallet, accountWallet, signer, walletType, restoreState, sessionOpenPending,
    sessionStatus: status,
  } = useTradingSession();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  if (!token || !mounted) return null;

  if (status === 'hidden') return null;
  const needsAction = status === 'approval_required' || status === 'renewal_due' || status === 'unavailable';
  const ok = status === 'ready';
  const label = status === 'checking' ? 'Checking session…'
    : status === 'ready' ? `Session · ${fmtExpiry(expiresAt!)}`
      : status === 'approval_required' ? 'Approval needed'
        : status === 'renewal_due' ? `Expiring · ${fmtExpiry(expiresAt!)}`
          : status === 'unavailable' ? 'Session unavailable'
            : 'Connect wallet';
  const actionLabel = status === 'unavailable' ? (walletFailed ? 'Retry wallet' : 'Retry')
    : status === 'renewal_due' ? 'Renew'
      : 'Approve';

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
            {label}
          </span>
        </div>
        {needsAction && (
          <>
            <button
              type="button"
              onClick={() => walletFailed ? retryWallet() : void renew()}
              disabled={renewing || sessionOpenPending || walletLoading || (!walletReady && !walletFailed)}
              className="px-2 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 text-micro uppercase tracking-wider hover:bg-amber-500/20 disabled:opacity-50"
            >
              {sessionOpenPending ? 'Checking…' : renewing ? '…' : actionLabel}
            </button>
            {status === 'unavailable' && <a href="/settings?tab=privacy" className="px-2 py-1 rounded-full border border-border text-text-muted text-micro uppercase tracking-wider hover:text-white">Recover</a>}
          </>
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
        {status === 'checking' && restoreState === 'timed_out' ? 'Session check is taking longer than usual' : label}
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
        <>
          <button
            type="button"
            onClick={() => walletFailed ? retryWallet() : void renew()}
            disabled={renewing || sessionOpenPending || walletLoading || (!walletReady && !walletFailed)}
            className="px-2.5 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 text-micro uppercase tracking-wider hover:bg-amber-500/20 disabled:opacity-50"
          >
            {sessionOpenPending ? 'Still checking…' : renewing ? 'Working…' : walletLoading ? 'Wallet…' : walletFailed ? 'Retry wallet' : status === 'unavailable' ? 'Retry session' : status === 'renewal_due' ? 'Renew session' : 'Approve session'}
          </button>
          {status === 'unavailable' && <a href="/settings?tab=privacy" className="px-2.5 py-1 rounded-full border border-border text-text-muted text-micro uppercase tracking-wider hover:text-white">Recover</a>}
        </>
      )}
    </div>
  );
}
