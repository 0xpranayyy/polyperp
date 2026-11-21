'use client';

import { useEffect, useState } from 'react';
import { getTradeActions } from '@/lib/trade-actions';

/**
 * Phone and tablet only: a Long / Short bar pinned above the bottom navigation.
 * The chart comes first on small screens, so this keeps the order ticket one tap
 * away. It hides while the ticket itself is on screen, so the buttons never
 * appear twice.
 */
export function MobileTradeBar({ ticketId }: { ticketId: string }) {
  const [ticketVisible, setTicketVisible] = useState(false);

  useEffect(() => {
    const el = document.getElementById(ticketId);
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setTicketVisible(e.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [ticketId]);

  const open = (side: 'buy' | 'sell') => {
    getTradeActions().setSide?.(side);
    const el = document.getElementById(ticketId);
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    // Focus the amount field without a second scroll jump.
    window.setTimeout(() => el.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.focus({ preventScroll: true }), reduce ? 0 : 350);
  };

  return (
    <div
      aria-hidden={ticketVisible}
      className={`xl:hidden pointer-events-none fixed inset-x-0 z-40 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-[env(safe-area-inset-bottom)] px-3 transition-[transform,opacity] duration-200 ${ticketVisible ? 'pointer-events-none translate-y-full opacity-0' : ''}`}
    >
      <div className="pointer-events-auto mx-auto grid max-w-[34rem] grid-cols-2 gap-2 rounded-2xl border border-white/[0.11] bg-[#101112]/95 p-2 shadow-[0_12px_40px_rgba(0,0,0,0.5)] backdrop-blur-2xl">
        <button type="button" tabIndex={ticketVisible ? -1 : 0} onClick={() => open('buy')}
          className="h-11 rounded-xl bg-green text-[15px] font-semibold text-black transition-[filter,transform] hover:brightness-105 focus-ring active:scale-[0.99] active:brightness-95">
          Long
        </button>
        <button type="button" tabIndex={ticketVisible ? -1 : 0} onClick={() => open('sell')}
          className="h-11 rounded-xl bg-red text-[15px] font-semibold text-black transition-[filter,transform] hover:brightness-105 focus-ring active:scale-[0.99] active:brightness-95">
          Short
        </button>
      </div>
    </div>
  );
}
