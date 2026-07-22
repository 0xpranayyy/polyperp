'use client';

import { useEffect } from 'react';
import { useStore } from '@/lib/store';
import { getTradeActions } from '@/lib/trade-actions';
import { pushToast } from '@/lib/toast-store';

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el.isContentEditable;
}

const HOTKEY_HELP = 'B/S side · M/L type · 1–4 size · Enter submit · Esc cancel · O/P/F panels';

export function useTradeHotkeys(enabled = true) {
  const commandOpen = useStore((s) => s.commandOpen);

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (commandOpen) return;
      const actions = getTradeActions();
      if (actions.isConfirmOpen?.()) {
        if (e.key === 'Escape') {
          e.preventDefault();
          actions.cancelConfirm?.();
        }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          actions.submit?.();
        }
        return;
      }

      if (isEditableTarget(e.target) || actions.isInputFocused?.()) {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          actions.submit?.();
        }
        return;
      }

      const key = e.key.toLowerCase();

      if (key === '?') {
        e.preventDefault();
        pushToast(HOTKEY_HELP, 'info');
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      switch (key) {
        case 'b':
          e.preventDefault();
          actions.setSide?.('buy');
          break;
        case 's':
          e.preventDefault();
          actions.setSide?.('sell');
          break;
        case 'm':
          e.preventDefault();
          actions.setOrderType?.('market');
          break;
        case 'l':
          e.preventDefault();
          actions.setOrderType?.('limit');
          break;
        case '1':
          e.preventDefault();
          actions.applySizePct?.(0.25);
          break;
        case '2':
          e.preventDefault();
          actions.applySizePct?.(0.5);
          break;
        case '3':
          e.preventDefault();
          actions.applySizePct?.(0.75);
          break;
        case '4':
          e.preventDefault();
          actions.applySizePct?.(1);
          break;
        case 'o':
          e.preventDefault();
          actions.switchBottomPanel?.('orders');
          break;
        case 'p':
          e.preventDefault();
          actions.switchBottomPanel?.('positions');
          break;
        case 'f':
          e.preventDefault();
          actions.switchBottomPanel?.('fills');
          break;
        case 'enter':
          e.preventDefault();
          actions.submit?.();
          break;
        case 'escape':
          actions.cancelConfirm?.();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, commandOpen]);
}
