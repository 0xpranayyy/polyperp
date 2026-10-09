'use client';

import clsx from 'clsx';
import { X } from 'lucide-react';
import { useToastStore, type Toast } from '@/lib/toast-store';

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  return (
    <div
      className={clsx(
        'pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-[var(--radius-control)] border backdrop-blur-xl shadow-2xl animate-fade-in text-sm',
        toast.kind === 'success' && 'bg-green/10 border-green/30 text-green',
        toast.kind === 'error' && 'bg-red/10 border-red/30 text-red',
        toast.kind === 'info' && 'bg-surface-2/95 border-border text-white',
      )}
    >
      <p className="flex-1 leading-snug">{toast.message}</p>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id)}
        className="opacity-60 hover:opacity-100 shrink-0 focus-ring rounded"
      >
        <X size={14} aria-hidden="true" />
      </button>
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
