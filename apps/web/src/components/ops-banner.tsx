'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Info, PartyPopper, Wrench, X } from 'lucide-react';
import { startOpsStatusPolling, useOpsStatus, useWalletAccess } from '@/lib/ops-status';
import { isAnnouncementDismissed, rememberAnnouncementDismissal } from '@/lib/announcement-dismissal';
import { useStore } from '@/lib/store';

/** Site-wide notice when an operator has paused trading or wallet setup. */
export function OpsBanner() {
  const { tradingPaused, walletSetupPaused, notice } = useOpsStatus();
  const restricted = useWalletAccess((s) => s.restricted);
  const token = useStore((s) => s.token);
  const ref = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState<{
    id: number; message: string; tone: 'info' | 'promo' | 'maintenance' | 'warning';
    ctaLabel: string | null; ctaUrl: string | null; endsAt: string | null;
  } | null>(null);
  const opsVisible = tradingPaused || walletSetupPaused || !!notice || restricted;
  const visible = opsVisible || !!announcement;
  useEffect(() => startOpsStatusPolling(), []);
  // Recheck the connected wallet's access on connect and every five minutes.
  useEffect(() => {
    void useWalletAccess.getState().check(token);
    if (!token) return;
    const t = setInterval(() => void useWalletAccess.getState().check(token), 5 * 60_000);
    return () => clearInterval(t);
  }, [token]);
  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      try {
        const response = await fetch('/api/announcements', { cache: 'no-store' });
        if (!response.ok) return;
        const result = await response.json() as { available?: boolean; announcement?: typeof announcement };
        if (disposed || !result.available) return;
        const next = result.announcement ?? null;
        if (next?.endsAt && new Date(next.endsAt).getTime() <= Date.now()) {
          setAnnouncement(null);
          return;
        }
        if (next) {
          if (isAnnouncementDismissed(window.localStorage, next.id)) { setAnnouncement(null); return; }
        }
        setAnnouncement(next);
      } catch { /* Keep the last known banner; operational pause notices are independent. */ }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { disposed = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  useEffect(() => {
    if (!announcement?.endsAt) return;
    const remaining = new Date(announcement.endsAt).getTime() - Date.now();
    if (remaining <= 0) { setAnnouncement(null); return; }
    const timer = window.setTimeout(() => setAnnouncement((current) => current?.id === announcement.id ? null : current), remaining);
    return () => window.clearTimeout(timer);
  }, [announcement?.id, announcement?.endsAt]);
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
    restricted && 'This wallet is restricted on PerpsX: new positions cannot be opened. Position-closing orders still require builder attribution; cancellations and withdrawals remain available.',
    tradingPaused && 'New positions are paused. Reduce-only orders still require builder attribution; cancellations remain available.',
    walletSetupPaused && 'Wallet setup and gasless funding are paused.',
    notice,
  ].filter(Boolean);
  return (
    <div ref={ref} className="fixed inset-x-0 top-0 z-[90] flex flex-col">
      {announcement && <div role="status" className={announcement.tone === 'warning' || announcement.tone === 'maintenance'
        ? 'flex min-h-10 items-center justify-center gap-3 border-b border-amber-300/30 bg-[#1a1405] py-2 pl-3 pr-12 text-center text-xs leading-snug text-amber-100 sm:pl-5 sm:pr-12'
        : 'flex min-h-10 items-center justify-center gap-3 border-b border-blue-200/30 bg-[#e8edff] py-2 pl-3 pr-12 text-center text-xs leading-snug text-blue-950 sm:pl-5 sm:pr-12'}>
        {announcement.tone === 'promo' ? <PartyPopper aria-hidden="true" size={15} className="hidden shrink-0 sm:block" />
          : announcement.tone === 'maintenance' || announcement.tone === 'warning' ? <Wrench aria-hidden="true" size={15} className="hidden shrink-0 sm:block" />
            : <Info aria-hidden="true" size={15} className="hidden shrink-0 sm:block" />}
        <span className="max-w-5xl">{announcement.message}</span>
        {announcement.ctaLabel && announcement.ctaUrl && <a href={announcement.ctaUrl} target={announcement.ctaUrl.startsWith('https://') ? '_blank' : undefined}
          rel={announcement.ctaUrl.startsWith('https://') ? 'noopener noreferrer' : undefined} className="shrink-0 font-semibold underline underline-offset-2">{announcement.ctaLabel}</a>}
        <button type="button" aria-label="Dismiss announcement" onClick={() => {
          rememberAnnouncementDismissal(window.localStorage, announcement.id);
          setAnnouncement(null);
        }} className="hit-44 absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full opacity-70 hover:opacity-100 focus-ring sm:right-4">
          <X aria-hidden="true" size={16} />
        </button>
      </div>}
      {opsVisible && <div role="status" className="flex items-start justify-center gap-2 border-b border-amber-400/30 bg-[#1a1405] px-4 py-1.5 text-center text-[11px] leading-snug text-amber-200 sm:text-xs">
        <AlertTriangle aria-hidden="true" size={14} className="mt-px shrink-0" />
        <span>{parts.join(' ')}</span>
      </div>}
    </div>
  );
}
