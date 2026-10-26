'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { Spinner } from '@/components/ui';
import { useEffect, useState } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { useStore } from '@/lib/store';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { useTradingSession } from '@/hooks/use-trading-session';
import { pushToast } from '@/lib/toast-store';

const PRIVY_READY_TIMEOUT_MS = 4000;

type WalletConnectButtonProps = {
  /** Primary pill — use for marketing CTAs */
  variant?: 'default' | 'primary';
  label?: string;
  className?: string;
};

export function WalletConnectButton({
  variant = 'default',
  label = 'Connect',
  className,
}: WalletConnectButtonProps) {
  const { ready, authenticated, login, logout: privyLogout, user } = usePrivy();
  const token = useStore((s) => s.token);
  const sessionSyncing = useStore((s) => s.sessionSyncing);
  const sessionSyncingSigner = useStore((s) => s.sessionSyncingSigner);
  const sessionSyncStage = useStore((s) => s.sessionSyncStage);
  const { address, walletFailed, retryWallet } = usePolymarketWalletClient();
  const { restoreState, renew, renewing, sessionOpenPending, walletReady, walletLoading } = useTradingSession();
  const currentSessionSyncing = sessionSyncing && sessionSyncingSigner === address?.toLowerCase();
  const [privyTimedOut, setPrivyTimedOut] = useState(false);

  const startLogin = async () => {
    try {
      await login();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (!/cancel|reject|denied/i.test(message)) {
        pushToast('Wallet connection could not start. Please try again.', 'error');
      }
    }
  };

  useEffect(() => {
    if (ready) {
      setPrivyTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setPrivyTimedOut(true), PRIVY_READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready]);

  const primaryClass =
    variant === 'primary'
      ? 'h-8 sm:h-9 px-4 sm:px-5 bg-white text-black hover:bg-white/90 active:scale-[0.98]'
      : 'px-4 py-2 bg-white text-black hover:bg-white/90';

  if (!ready && !privyTimedOut) {
    return (
      <button
        type="button"
        disabled
        aria-busy="true"
        className={clsx(
          'inline-flex items-center justify-center text-sm font-medium rounded-full opacity-70 cursor-wait',
          primaryClass,
          className,
        )}
      >
        {label}
      </button>
    );
  }

  if (!ready && privyTimedOut) {
    return (
      <button
        type="button"
        onClick={() => window.location.reload()}
        className={clsx(
          'inline-flex items-center justify-center text-sm font-medium rounded-full transition-all duration-300',
          primaryClass,
          className,
        )}
      >
        Retry wallet
      </button>
    );
  }

  if (!currentSessionSyncing && authenticated && !token && walletFailed) {
    return (
      <button
        type="button"
        onClick={retryWallet}
        className={clsx(
          'inline-flex items-center justify-center text-sm font-medium rounded-full transition-colors hover:bg-white/[0.06]',
          primaryClass,
          className,
        )}
      >
        Retry wallet
      </button>
    );
  }

  if (authenticated && !token && walletLoading) {
    return (
      <button type="button" disabled aria-busy="true"
        className={clsx('inline-flex items-center justify-center gap-2 text-sm font-medium rounded-full border border-white/[0.12] text-text-muted cursor-wait', primaryClass, className)}>
        <Spinner size="sm" tone="current" />Preparing wallet…
      </button>
    );
  }

  if (authenticated && !token && (restoreState === 'timed_out' || restoreState === 'failed')) {
    return (
      <button
        type="button"
        onClick={() => void renew()}
        disabled={sessionOpenPending || renewing}
        className={clsx(
          'inline-flex items-center justify-center text-sm font-medium transition-colors hover:bg-white/[0.06] disabled:opacity-50',
          variant === 'primary' ? 'min-h-[48px] px-8 rounded-full' : 'px-4 py-2 rounded-full',
          primaryClass,
          className,
        )}
      >
        {sessionOpenPending ? 'Session check pending…' : renewing ? 'Checking…' : 'Retry session'}
      </button>
    );
  }

  if (currentSessionSyncing) {
    return (
      <button
        type="button"
        disabled
        aria-busy="true"
        className={clsx(
          'inline-flex items-center justify-center gap-2 text-sm font-medium rounded-full border border-white/[0.12] text-text-muted cursor-wait',
          variant === 'primary' ? 'min-h-[48px] px-8' : 'px-4 py-2',
          className,
        )}
      >
        <Spinner size="sm" tone="current" />
        {sessionSyncStage === 'verifying_access' ? 'Checking access…'
          : sessionSyncStage === 'preparing_wallet' ? 'Preparing wallet…'
            : sessionSyncStage === 'restoring_session' ? 'Restoring session…'
              : sessionSyncStage === 'finishing_sign_in' ? 'Finishing sign-in…'
                : 'Preparing session…'}
      </button>
    );
  }

  if (authenticated && !token) {
    return (
      <button
        type="button"
        onClick={() => void renew()}
        disabled={renewing || sessionOpenPending || !address || !walletReady}
        className={clsx(
          'inline-flex items-center justify-center text-sm font-medium rounded-full transition-all duration-300 disabled:opacity-50',
          primaryClass,
          className,
        )}
      >
        {sessionOpenPending ? 'Checking session…' : renewing ? 'Approving…' : label === 'Connect' ? 'Approve trading session' : label}
      </button>
    );
  }

  if (!authenticated) {
    return (
      <button
        type="button"
        onClick={() => void startLogin()}
        className={clsx(
          'inline-flex items-center justify-center text-sm font-medium rounded-full transition-all duration-300',
          primaryClass,
          className,
        )}
      >
        {label}
      </button>
    );
  }

  if (token) {
    return (
      <Link
        href={DEFAULT_TRADE_HREF}
        className={clsx(
          'inline-flex items-center justify-center text-sm font-medium rounded-full transition-all duration-300',
          primaryClass,
          className,
        )}
      >
        Open terminal
      </Link>
    );
  }

  const addr = user?.wallet?.address;
  const connectedLabel = addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : 'Connected';

  return (
    <button
      type="button"
      onClick={() => {
        void (async () => {
          await privyLogout();
          useStore.getState().logout();
        })();
      }}
      className={clsx(
        'inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-2 border border-border text-sm font-medium hover:border-border-hover transition-all',
        className,
      )}
    >
      <div className="w-5 h-5 rounded-full bg-surface-3 border border-border" />
      {connectedLabel}
    </button>
  );
}
