'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useFeedStatus } from '@/lib/feed-status';

/** Market data is considered stale after this long without an update. */
const STALE_MS = 30_000;

/** Compact market-data freshness indicator backed by real update times. */
export function FeedStatusPill({ className }: { className?: string }) {
  const mode = useFeedStatus((s) => s.mode);
  const lastUpdate = useFeedStatus((s) => s.lastUpdate);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const age = lastUpdate ? Math.max(0, Math.round((now - lastUpdate) / 1000)) : null;
  const stale = lastUpdate != null && now - lastUpdate > STALE_MS;
  const state = mode === 'offline' ? 'offline' : stale ? 'stale' : mode;
  const label = {
    connecting: 'Connecting',
    stream: 'Streaming',
    poll: 'Polling',
    stale: 'Delayed',
    offline: 'Reconnecting',
  }[state];
  const tone = state === 'stream' || state === 'poll' ? 'bg-green' : state === 'connecting' ? 'bg-text-dim' : 'bg-amber-400';

  return (
    <span
      role="status"
      aria-live="off"
      title="Polymarket Perps market data"
      className={clsx('inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] text-text-muted', className)}
    >
      <span className="relative flex h-2 w-2">
        {state === 'stream' && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-green opacity-50 motion-reduce:hidden" />}
        <span className={clsx('relative h-2 w-2 rounded-full', tone)} />
      </span>
      <span className="font-medium text-white/80">{label}</span>
      {age != null && <span className="tabular-nums text-text-dim">· {age < 2 ? 'just now' : `${age}s ago`}</span>}
    </span>
  );
}
