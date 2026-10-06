'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';

const KEY = 'perpsx:storage-notice-dismissed';
export function StorageNotice() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try { setVisible(localStorage.getItem(KEY) !== '1'); } catch { setVisible(true); }
  }, []);
  if (!visible) return null;
  return <aside aria-label="Browser storage notice" className="fixed bottom-4 left-4 z-[60] max-w-md rounded-xl border border-border bg-surface/95 p-4 shadow-2xl backdrop-blur-xl">
    <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium text-white">Your data stays in this browser</p><p className="mt-1 text-xs leading-relaxed text-text-muted">PerpsX stores settings, audit activity, account details, and trading-session credentials locally to run The Terminal. Review what is stored in our <Link href="/legal/cookies" className="underline text-white">Cookie &amp; Storage Policy</Link> or manage it in Settings.</p></div>
      <button type="button" aria-label="Dismiss storage notice" className="rounded p-1 text-text-muted hover:text-white focus-ring" onClick={() => { try { localStorage.setItem(KEY, '1'); } catch { /* optional preference */ } setVisible(false); }}><X size={15} aria-hidden="true" /></button></div>
  </aside>;
}
