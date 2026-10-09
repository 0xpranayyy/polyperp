'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { getFeatureFlags } from '@/lib/feature-flags';

const KEY = 'perpsx:storage-notice-dismissed';

/**
 * Remembers the dismissal across three levels, because the previous version
 * only wrote to localStorage and swallowed the failure. Where storage is
 * unavailable — private windows, blocked site data — the write threw, the
 * notice hid for that render, and came straight back on the next page load.
 *
 * The module-level flag is the floor: even with every storage mechanism
 * refused, the notice will not reappear again in this tab.
 */
let dismissedThisSession = false;

function readDismissed(): boolean {
  if (dismissedThisSession) return true;
  try {
    if (localStorage.getItem(KEY) === '1') return true;
  } catch { /* storage unavailable */ }
  try {
    if (sessionStorage.getItem(KEY) === '1') return true;
  } catch { /* storage unavailable */ }
  return false;
}

function writeDismissed() {
  dismissedThisSession = true;
  try { localStorage.setItem(KEY, '1'); } catch { /* fall through */ }
  try { sessionStorage.setItem(KEY, '1'); } catch { /* in-memory flag still holds */ }
}

export function StorageNotice() {
  const [visible, setVisible] = useState(false);
  const pathname = usePathname();
  const token = useStore((s) => s.token);

  useEffect(() => {
    setVisible(!readDismissed());
  }, []);

  // Connecting a wallet is a clearer acceptance than clicking a cross, and the
  // notice is only in the way from that point on.
  useEffect(() => {
    if (token && visible) {
      writeDismissed();
      setVisible(false);
    }
  }, [token, visible]);

  // Redundant on the pages that explain the same thing in full.
  if (pathname?.startsWith('/legal')) return null;
  if (!visible) return null;

  return (
    <aside
      aria-label="Browser storage notice"
      className="fixed bottom-4 left-4 z-[60] max-w-md rounded-[var(--radius-panel)] border border-border bg-surface/95 p-4 shadow-2xl backdrop-blur-xl"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-white">Your data stays in this browser</p>
          <p className="mt-1 text-xs leading-relaxed text-text-muted">
            PerpsX stores settings, audit activity, account details, and trading-session
            credentials locally to run The Terminal. Review what is stored in our{' '}
            <Link href="/legal/cookies" className="underline text-white">Cookie &amp; Storage Policy</Link>
            {' '}or manage it in Settings.
            {getFeatureFlags().rewards && ' If you join Rewards, your address, reported fills and points are stored on a PerpsX server.'}
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss storage notice"
          className="rounded p-1 text-text-muted hover:text-white focus-ring"
          onClick={() => { writeDismissed(); setVisible(false); }}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
