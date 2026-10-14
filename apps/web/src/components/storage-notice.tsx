'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { useNavMode } from '@/hooks/use-nav-mode';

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
  const navMode = useNavMode();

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
      className={clsx(
        'fixed left-1/2 z-[60] flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-3 rounded-[14px] sm:rounded-full border border-white/[0.1] bg-[#121212]/95 py-1.5 pl-4 pr-1.5 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.8)] backdrop-blur-xl',
        // Sit above the app's bottom navigation on phones, and on the
        // terminal also above the Long/Short bar (mobile-trade-bar.tsx, below
        // xl), which it otherwise covered on a first visit.
        pathname?.startsWith('/trade/')
          ? 'bottom-[calc(7.75rem+env(safe-area-inset-bottom))] md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] xl:bottom-4'
          : navMode === 'app'
            ? 'bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-4'
            : 'bottom-[calc(0.75rem+env(safe-area-inset-bottom))] md:bottom-4',
      )}
    >
      <p className="min-w-0 text-[12.5px] leading-tight text-white/65">
        Settings and your session are stored in this browser.{' '}
        <Link href="/legal/cookies" className="whitespace-nowrap text-white underline decoration-white/30 underline-offset-2 hover:decoration-white">
          Policy
        </Link>
      </p>
      <button
        type="button"
        className="h-7 shrink-0 rounded-full bg-white px-3 text-[12px] font-semibold text-black transition-colors hover:bg-white/90 focus-ring"
        onClick={() => { writeDismissed(); setVisible(false); }}
      >
        OK
      </button>
    </aside>
  );
}
