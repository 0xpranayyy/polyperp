'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, SearchX, TrendingUp } from 'lucide-react';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { EmptyState } from '@/components/ui';
import { useFocusTrap } from '@/hooks/use-focus-trap';

export function CommandPalette() {
  const router = useRouter();
  const { commandOpen, setCommandOpen, markets, refreshMarkets } = useStore(useShallow((s) => ({ commandOpen: s.commandOpen, setCommandOpen: s.setCommandOpen, markets: s.markets, refreshMarkets: s.refreshMarkets })));
  const [query, setQuery] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, commandOpen);

  useEffect(() => {
    if (commandOpen) refreshMarkets();
  }, [commandOpen, refreshMarkets]);

  useEffect(() => {
    if (!commandOpen) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCommandOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandOpen, setCommandOpen]);

  if (!commandOpen) return null;

  const filtered = markets.filter(
    (m) =>
      m.symbol.toLowerCase().includes(query.toLowerCase()) ||
      m.name.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] bg-black/70 backdrop-blur-sm"
      onClick={() => setCommandOpen(false)}
    >
      <div
        className="w-full max-w-lg mx-4 focus:outline-none bg-surface border border-border rounded-[var(--radius-panel)] shadow-2xl overflow-hidden"
        ref={panelRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Search markets"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
          <Search aria-hidden="true" size={16} className="text-text-muted shrink-0" />
          {/* No autoFocus: useFocusTrap focuses this first control, and autoFocus
              would move focus before the trap records the opener to return to. */}
          <input
            type="search"
            aria-label="Search markets"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search markets"
            className="flex-1 bg-transparent text-sm text-white placeholder:text-text-dim focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-surface-2 text-xs text-text-dim">ESC</kbd>
        </div>
        <div className="max-h-72 overflow-y-auto py-2">
          {filtered.length === 0 ? (
            <EmptyState icon={SearchX} title="No markets found" description="Try a different market name or ticker." />
          ) : (
            filtered.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setCommandOpen(false);
                  router.push(`/trade/${m.id}`);
                }}
                className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-surface-2 transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <TrendingUp aria-hidden="true" size={14} className="text-text-muted shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{m.symbol}</p>
                    <p className="text-xs text-text-muted truncate">{m.name}</p>
                  </div>
                </div>
                <span className="text-sm tabular-nums text-text-muted shrink-0 ml-2">
                  ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
