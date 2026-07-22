'use client';

import { usePrivy } from '@privy-io/react-auth';

export function WalletConnectButton() {
  const { ready, authenticated, login, logout, user } = usePrivy();

  if (!ready) {
    return (
      <div className="inline-flex items-center justify-center min-w-[5.5rem] h-9 rounded-full bg-surface-2 border border-border animate-pulse" />
    );
  }

  if (!authenticated) {
    return (
      <button
        type="button"
        onClick={login}
        className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-full bg-white text-black hover:bg-neutral-200 transition-all"
      >
        Connect
      </button>
    );
  }

  const addr = user?.wallet?.address;
  const label = addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : 'Connected';

  return (
    <button
      type="button"
      onClick={logout}
      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-2 border border-border text-sm font-medium hover:border-border-hover transition-all"
    >
      <div className="w-5 h-5 rounded-full bg-surface-3 border border-border" />
      {label}
    </button>
  );
}
