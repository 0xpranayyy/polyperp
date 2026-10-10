'use client';

import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { startOpsStatusPolling, useOpsStatus } from '@/lib/ops-status';

/** Site-wide notice when an operator has paused trading or wallet setup. */
export function OpsBanner() {
  const { tradingPaused, walletSetupPaused, notice } = useOpsStatus();
  const ref = useRef<HTMLDivElement>(null);
  const visible = tradingPaused || walletSetupPaused || !!notice;
  useEffect(() => startOpsStatusPolling(), []);
  // Navigation offsets itself by --ops-banner-h so the banner never covers it.
  useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!visible || !el) { root.style.removeProperty('--ops-banner-h'); return; }
    const ro = new ResizeObserver(() => root.style.setProperty('--ops-banner-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty('--ops-banner-h'); };
  }, [visible]);
  if (!visible) return null;
  const parts = [
    tradingPaused && 'New orders are paused; closing and cancelling still work.',
    walletSetupPaused && 'Wallet setup and gasless funding are paused.',
    notice,
  ].filter(Boolean);
  return (
    <div ref={ref} role="status" className="fixed inset-x-0 top-0 z-[90] flex items-start justify-center gap-2 border-b border-amber-400/30 bg-[#1a1405] px-4 py-1.5 text-center text-[11px] leading-snug text-amber-200 sm:text-xs">
      <AlertTriangle aria-hidden="true" size={14} className="mt-px shrink-0" />
      <span>{parts.join(' ')}</span>
    </div>
  );
}
