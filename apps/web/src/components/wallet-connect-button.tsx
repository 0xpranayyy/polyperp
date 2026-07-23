'use client';

import clsx from 'clsx';
import { usePrivy } from '@privy-io/react-auth';

type WalletConnectButtonProps = {
  /** Primary white pill — use for marketing CTAs */
  variant?: 'default' | 'primary';
  label?: string;
  className?: string;
};

export function WalletConnectButton({
  variant = 'default',
  label = 'Connect',
  className,
}: WalletConnectButtonProps) {
  const { ready, authenticated, login, logout, user } = usePrivy();

  if (!ready) {
    return (
      <div
        className={clsx(
          'inline-flex items-center justify-center min-w-[5.5rem] h-9 rounded-full bg-surface-2 border border-border animate-pulse',
          className,
        )}
      />
    );
  }

  if (!authenticated) {
    return (
      <button
        type="button"
        onClick={login}
        className={clsx(
          'inline-flex items-center justify-center text-sm font-medium rounded-full transition-all duration-300',
          variant === 'primary'
            ? 'h-8 sm:h-9 px-4 sm:px-5 bg-white text-black hover:bg-neutral-200 active:scale-[0.98]'
            : 'px-4 py-2 bg-white text-black hover:bg-neutral-200',
          className,
        )}
      >
        {label}
      </button>
    );
  }

  const addr = user?.wallet?.address;
  const connectedLabel = addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : 'Connected';

  return (
    <button
      type="button"
      onClick={logout}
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
