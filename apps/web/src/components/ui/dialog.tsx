'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { Button } from './button';

/**
 * Modal dialog.
 *
 * Rendered through a portal into document.body. That is not incidental: a
 * `position: fixed` element stops being positioned against the viewport if any
 * ancestor has a transform, filter, backdrop-filter or will-change, and the
 * trade page has all of those nearby. When that happened the dialog was sized
 * and stacked against an ancestor instead of the screen — it looked
 * see-through, its rows stretched across the page, and clicks landed on the
 * order book behind it rather than on its own buttons.
 *
 * Portalling to the body removes every one of those ancestors from the
 * equation, so the overlay always covers the viewport and always receives the
 * clicks.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [mounted, setMounted] = useState(false);

  // document.body only exists on the client; portals cannot run during SSR.
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const focusable = () => panel?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? [];
    (focusable()[0] ?? panel)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onCloseRef.current(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const items = Array.from(focusable());
      if (!items.length) { e.preventDefault(); panel.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        e.preventDefault(); first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open]);

  if (!open || !mounted) return null;

  const overlay = (
    <div
      // zIndex inline so no utility or stacking context can undercut it, and
      // pointerEvents explicit so the overlay always takes the click.
      style={{ zIndex: 2147483000, pointerEvents: 'auto' }}
      className="fixed inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <button
        type="button"
        aria-label="Close dialog"
        // Opaque enough that nothing behind reads through as interactive.
        className="absolute inset-0 bg-black/90 cursor-default"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        className={clsx(
          // Solid background, never translucent: this panel sits over a live
          // order book and anything showing through reads as broken.
          'relative w-full bg-surface border border-border shadow-2xl',
          'rounded-t-[var(--radius-panel)] sm:rounded-[var(--radius-panel)] max-h-[90dvh] overflow-hidden flex flex-col',
          size === 'sm' && 'sm:max-w-sm',
          size === 'md' && 'sm:max-w-md',
          size === 'lg' && 'sm:max-w-lg',
          size === 'xl' && 'sm:max-w-2xl',
        )}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border shrink-0">
          <h2 id="dialog-title" className="text-sm font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full text-text-muted hover:text-white hover:bg-surface-2 transition-colors"
          >
            <X aria-hidden="true" size={16} />
          </button>
        </div>
        <div className="px-4 py-4 overflow-y-auto">{children}</div>
        {footer && (
          <div className="px-4 py-3 border-t border-border bg-surface shrink-0">{footer}</div>
        )}
      </div>
    </div>
  );

  return createPortal(overlay, document.body);
}

export function DialogActions({
  onCancel,
  onConfirm,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  loading,
  confirmVariant = 'primary',
}: {
  onCancel: () => void;
  onConfirm: () => void;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  confirmVariant?: 'primary' | 'danger' | 'buy' | 'sell';
}) {
  return (
    <div className="flex gap-2">
      <Button variant="secondary" className="flex-1" onClick={onCancel} disabled={loading}>
        {cancelLabel}
      </Button>
      <Button
        variant={confirmVariant}
        className="flex-1"
        onClick={onConfirm}
        disabled={loading}
      >
        {loading ? 'Submitting…' : confirmLabel}
      </Button>
    </div>
  );
}
