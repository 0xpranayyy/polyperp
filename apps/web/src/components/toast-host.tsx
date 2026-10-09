'use client';

import clsx from 'clsx';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useToastStore, type Toast } from '@/lib/toast-store';

const KIND = {
  success: { icon: CheckCircle2, tone: 'text-green', bar: 'bg-green' },
  error: { icon: XCircle, tone: 'text-red', bar: 'bg-red' },
  info: { icon: Info, tone: 'text-brand', bar: 'bg-brand' },
} as const;

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const { icon: Icon, tone, bar } = KIND[toast.kind];
  return (
    <div className="toast-enter pointer-events-auto relative overflow-hidden rounded-[var(--radius-control)] border border-white/[0.1] bg-[#0c0c0c]/95 shadow-[0_18px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl">
      <span aria-hidden className={clsx('absolute inset-y-2 left-0 w-0.5 rounded-full', bar)} />
      <div className="flex items-start gap-3 py-3 pl-4 pr-3 text-sm">
        <Icon aria-hidden="true" size={16} className={clsx('mt-0.5 shrink-0', tone)} />
        <p className="flex-1 leading-snug text-white/90">{toast.message}</p>
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={() => onDismiss(toast.id)}
          className="-mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-dim hover:bg-white/[0.06] hover:text-white focus-ring"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {/* Matches the store's 5s auto-dismiss. */}
      <span aria-hidden className={clsx('toast-timer absolute bottom-0 left-0 h-px w-full opacity-50', bar)} />
    </div>
  );
}

/**
 * Toast outlet.
 *
 * Two live regions, both always mounted. Mounting matters: a screen reader only
 * announces changes to a live region that already existed when the change
 * happened, so a container that unmounts while empty announces nothing. This
 * previously returned null with no toasts, which made every fill and every
 * trading error silent to assistive tech.
 *
 * Errors go in an assertive region because they interrupt — a rejected order is
 * something the trader has to act on. Everything else is polite.
 */
export function ToastHost() {
  const { toasts, dismiss } = useToastStore();

  const errors = toasts.filter((t) => t.kind === 'error');
  const others = toasts.filter((t) => t.kind !== 'error');

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none">
      <div role="status" aria-live="polite" aria-atomic="false" className="flex flex-col gap-2">
        {others.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="false" className="flex flex-col gap-2">
        {errors.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
    </div>
  );
}
