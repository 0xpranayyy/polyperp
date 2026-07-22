'use client';

import { usePrivy } from '@privy-io/react-auth';

export function WalletConnectButton() {
  const { ready, authenticated, login, logout, user } = usePrivy();

  if (!ready) {
    return (
      <div className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-full bg-surface-2 text-text-dim border border-border">
        ...
      </div>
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
  const label = addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : (user?.email?.address ?? 'Account');

  return (
    <button
      type="button"
      onClick={logout}
      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-2 border border-border text-sm font-medium hover:border-border-hover transition-all"
    >
      <div className="w-5 h-5 rounded-full bg-gradient-to-br from-white/20 to-white/5 border border-border" />
      {label}
    </button>
  );
}
