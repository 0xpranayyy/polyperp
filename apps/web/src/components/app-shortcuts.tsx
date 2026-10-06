'use client';

import { useEffect } from 'react';
import { useStore } from '@/lib/store';

export function AppShortcuts() {
  const setCommandOpen = useStore((s) => s.setCommandOpen);
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen(true);
      } else if (event.key === '?' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target;
        const editable = target instanceof HTMLElement && (
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable
        );
        if (!editable) {
          event.preventDefault();
          setShortcutsOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandOpen, setShortcutsOpen]);
  return null;
}
