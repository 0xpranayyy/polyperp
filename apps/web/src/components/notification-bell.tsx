'use client';

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Bell } from 'lucide-react';
import { useStore } from '@/lib/store';
import { useNotifications } from '@/lib/notification-store';
import { describeNotification } from '@/lib/notifications';
import { usePriceDecimals } from '@/hooks/use-price-decimals';
import { fmtPrice } from '@/lib/format-market';
import { timeAgo } from '@/lib/format-account';

/** Account notifications from Polymarket Perps, with unread count and mark-all-read. */
export function NotificationBell() {
  const token = useStore((s) => s.token);
  const markets = useStore((s) => s.markets);
  const decimalsFor = usePriceDecimals();
  const { items, unread, loaded, load, markAllRead } = useNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { if (token) void load(token); }, [token, load]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!token) return null;
  const marketFor = (instrumentId: number | null) => markets.find((m) => m.instrumentId === instrumentId);

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] text-text-muted transition-colors hover:border-white/[0.14] hover:text-white focus-ring lg:h-8 lg:w-8">
        <Bell aria-hidden="true" size={14} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red px-1 font-data text-[10px] font-semibold tabular-nums text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications"
          // The bell sits third from the right in the nav, so a panel anchored
          // to it and ~345px wide ran off the left edge of a phone and clipped
          // the symbol and size of every row. On phones it is pinned to the
          // viewport under the nav instead; from sm up there is room to the
          // right of the bell, so it goes back to being a dropdown.
          className="fixed inset-x-2 top-[calc(var(--app-nav-h)+0.25rem)] z-50 overflow-hidden rounded-[16px] border border-white/[0.1] bg-[#111] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(92vw,380px)]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={() => void markAllRead(token)} className="text-xs text-text-muted hover:text-white focus-ring rounded-sm">Mark all read</button>
            )}
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {!loaded && <li className="px-4 py-6 text-center text-sm text-text-dim">Loading…</li>}
            {loaded && items.length === 0 && <li className="px-4 py-8 text-center text-sm text-text-dim">No notifications yet. Fills, closes, cancellations and liquidation warnings appear here.</li>}
            {items.map((n) => {
              const m = marketFor(n.instrumentId);
              const v = describeNotification(n, m?.symbol ?? `Instrument ${n.instrumentId ?? '—'}`, (p) => fmtPrice(p, m ? decimalsFor(m.id) : 2));
              return (
                <li key={n.id} className={clsx('flex gap-3 border-b border-white/[0.05] px-4 py-3 last:border-0', !n.read && 'bg-white/[0.025]')}>
                  <span aria-hidden className={clsx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                    v.tone === 'bad' ? 'bg-red' : v.tone === 'good' ? 'bg-green' : v.tone === 'warn' ? 'bg-amber-400' : 'bg-white/40', n.read && 'opacity-30')} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-white">{v.title}</p>
                    <p className="mt-0.5 text-xs text-text-muted">{v.body}</p>
                  </div>
                  <span className="shrink-0 text-[11px] text-text-dim" title={new Date(n.ts).toLocaleString()}>{timeAgo(new Date(n.ts).toISOString())}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
