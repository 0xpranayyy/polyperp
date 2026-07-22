'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, TrendingUp } from 'lucide-react';
import { useStore } from '@/lib/store';

export function CommandPalette() {
  const router = useRouter();
  const { commandOpen, setCommandOpen, markets, refreshMarkets } = useStore();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (commandOpen) refreshMarkets();
  }, [commandOpen, refreshMarkets]);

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
        className="w-full max-w-lg bg-surface border border-border rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
          <Search size={16} className="text-text-muted shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search markets..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-text-dim focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-surface-2 text-xs text-text-dim">ESC</kbd>
        </div>
        <div className="max-h-72 overflow-y-auto py-2">
          {filtered.length === 0 ? (
            <p className="px-4 py-6 text-sm text-text-muted text-center">No markets found</p>
          ) : (
            filtered.map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  setCommandOpen(false);
                  router.push(`/trade/${m.id}`);
                }}
                className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-surface-2 transition-colors text-left"
              >
                <div className="flex items-center gap-3">
                  <TrendingUp size={14} className="text-text-muted" />
                  <div>
                    <p className="text-sm font-medium">{m.symbol}</p>
                    <p className="text-xs text-text-muted">{m.name}</p>
                  </div>
                </div>
                <span className="text-sm tabular-nums text-text-muted">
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
