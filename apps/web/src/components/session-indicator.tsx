'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { useTradingSession } from '@/hooks/use-trading-session';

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
  const { token } = useStore();
  const { connected, expired, nearExpiry, expiresAt, renewing, renew, proxy, walletReady, walletLoading } = useTradingSession();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  if (!token || !mounted) return null;

  const needsAction = expired || nearExpiry || !connected;
  const ok = connected && !nearExpiry;

  if (compact) {
    return (
      <div className="flex items-center gap-1">
        <div
          className={clsx(
            'flex items-center gap-1.5 px-2 py-1 rounded-full border text-[10px] uppercase tracking-wider',
            ok ? 'border-green/30 bg-green/5 text-green' : 'border-amber-500/30 bg-amber-500/5 text-amber-400',
          )}
          title={proxy ? `Proxy ${proxy}` : undefined}
        >
          <span className={clsx('w-1.5 h-1.5 rounded-full shrink-0', ok ? 'bg-green' : 'bg-amber-400')} />
          <span className="hidden sm:inline">
            {expired || !connected ? 'Expired' : nearExpiry ? fmtExpiry(expiresAt!) : `Session · ${fmtExpiry(expiresAt!)}`}
          </span>
        </div>
        {needsAction && (
          <button
            type="button"
            onClick={() => void renew()}
            disabled={renewing || walletLoading || !walletReady}
            className="px-2 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] uppercase tracking-wider hover:bg-amber-500/20 disabled:opacity-50"
          >
            {renewing ? '…' : 'Renew'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="hidden sm:flex items-center gap-1.5">
      <div
        className={clsx(
          'flex items-center gap-2 px-2.5 py-1 rounded-full border text-[10px] uppercase tracking-wider',
          ok ? 'border-green/30 bg-green/5 text-green' : 'border-amber-500/30 bg-amber-500/5 text-amber-400',
        )}
        title={proxy ? `Proxy ${proxy}` : undefined}
      >
        <span className={clsx('w-1.5 h-1.5 rounded-full shrink-0', ok ? 'bg-green' : 'bg-amber-400')} />
        {expired || !connected
          ? 'Expired'
          : nearExpiry
            ? `Expiring · ${fmtExpiry(expiresAt!)}`
            : `Session · ${fmtExpiry(expiresAt!)}`}
      </div>
      {needsAction && (
        <button
          type="button"
          onClick={() => void renew()}
          disabled={renewing || walletLoading || !walletReady}
          className="px-2.5 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] uppercase tracking-wider hover:bg-amber-500/20 disabled:opacity-50"
        >
          {renewing ? 'Renewing…' : walletLoading ? 'Wallet…' : 'Renew'}
        </button>
      )}
    </div>
  );
}
