'use client';

import clsx from 'clsx';
import { X } from 'lucide-react';
import { useToastStore } from '@/lib/toast-store';

export function ToastHost() {
  const { toasts, dismiss } = useToastStore();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 z-[100] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={clsx(
            'pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl border backdrop-blur-xl shadow-2xl animate-fade-in text-sm',
            t.kind === 'success' && 'bg-green/10 border-green/30 text-green',
            t.kind === 'error' && 'bg-red/10 border-red/30 text-red',
            t.kind === 'info' && 'bg-surface-2/95 border-border text-white',
          )}
        >
          <p className="flex-1 leading-snug">{t.message}</p>
          <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(t.id)} className="opacity-60 hover:opacity-100 shrink-0">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
