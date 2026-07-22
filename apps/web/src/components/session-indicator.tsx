'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { useTradingSession } from '@/hooks/use-trading-session';

function fmtExpiry(ms: number) {
  const diff = ms - Date.now();
  if (diff <= 0) return 'Expired';
  const days = Math.floor(diff / 86400000);
  if (days >= 1) return `${days}d left`;
  const hrs = Math.floor(diff / 3600000);
  if (hrs >= 1) return `${hrs}h left`;
  const mins = Math.max(1, Math.floor(diff / 60000));
  return `${mins}m left`;
}

export function SessionIndicator() {
  const { token } = useStore();
  const { connected, expired, nearExpiry, expiresAt, renewing, renew, proxy } = useTradingSession();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  if (!token || !mounted) return null;

  const needsAction = expired || nearExpiry || !connected;

  return (
    <div className="hidden sm:flex items-center gap-1.5">
      <div
        className={clsx(
          'flex items-center gap-2 px-2.5 py-1 rounded-full border text-[10px] uppercase tracking-wider',
          connected && !nearExpiry
            ? 'border-green/30 bg-green/5 text-green'
            : 'border-amber-500/30 bg-amber-500/5 text-amber-400',
        )}
        title={proxy ? `Proxy ${proxy}` : undefined}
      >
        <span
          className={clsx(
            'w-1.5 h-1.5 rounded-full',
            connected && !nearExpiry ? 'bg-green animate-pulse' : 'bg-amber-400',
          )}
        />
        {expired || !connected
          ? 'Session expired'
          : nearExpiry
            ? `Expiring · ${fmtExpiry(expiresAt!)}`
            : `Perps · ${fmtExpiry(expiresAt!)}`}
      </div>
      {needsAction && (
        <button
          type="button"
          onClick={() => void renew()}
          disabled={renewing}
          className="px-2.5 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] uppercase tracking-wider hover:bg-amber-500/20 disabled:opacity-50"
        >
          {renewing ? 'Renewing…' : 'Renew'}
        </button>
      )}
    </div>
  );
}
