'use client';

import { EmptyState } from '@/components/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { ChevronDown, Search, SearchX } from 'lucide-react';
import type { Market, AssetClass } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { fmtPct, fmtPrice } from '@/lib/format-market';
import { MarketIcon } from '@/components/market-icon';

const CLASS_LABEL: Record<AssetClass, string> = {
  crypto: 'Crypto',
  equity: 'Stocks',
  index: 'Indices',
  commodity: 'Commodities',
  other: 'Other',
};

export function MarketSwitcher({ market }: { market: Market }) {
  const router = useRouter();
  const markets = useStore((s) => s.markets);
  const setCommandOpen = useStore((s) => s.setCommandOpen);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return markets;
    return markets.filter(
      (m) =>
        m.symbol.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.assetClass.includes(q),
    );
  }, [markets, query]);

  const grouped = useMemo(() => {
    const map = new Map<AssetClass, Market[]>();
    for (const m of filtered) {
      const list = map.get(m.assetClass) ?? [];
      list.push(m);
      map.set(m.assetClass, list);
    }
    return map;
  }, [filtered]);

  const pick = (m: Market) => {
    setOpen(false);
    setQuery('');
    router.push(`/trade/${m.id}`);
  };

  return (
    <div className="relative min-w-0 max-w-[calc(100vw-10rem)] xl:max-w-none" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="flex min-w-0 items-center gap-2 rounded-[var(--radius-control)] border border-border bg-surface-2 px-2.5 py-2 transition-colors hover:border-border-hover focus-ring xl:px-3"
      >
        <MarketIcon market={market} size="sm" />
        <div className="min-w-0 text-left">
          <p className="text-sm font-semibold truncate">{market.symbol}</p>
          <p className="text-micro text-text-dim truncate capitalize">{market.name}</p>
        </div>
        <ChevronDown aria-hidden="true" size={14} className={clsx('text-text-muted shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 w-[min(100vw-2rem,22rem)] z-50 rounded-[var(--radius-panel)] border border-border bg-surface-2 shadow-2xl overflow-hidden animate-fade-in">
          <div className="p-2 border-b border-border">
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-[var(--radius-control)] bg-surface border border-border">
              <Search aria-hidden="true" size={14} className="text-text-dim shrink-0" />
              <input
                autoFocus
                type="search"
                aria-label="Search markets"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search markets"
                className="flex-1 bg-transparent text-sm text-white placeholder:text-text-dim focus:outline-none"
              />
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <EmptyState icon={SearchX} title="No markets match" description="Try a different name or ticker." />
            ) : (
              [...grouped.entries()].map(([assetClass, list]) => (
                <div key={assetClass}>
                  <p className="px-3 pt-2.5 pb-1 text-xs text-text-dim">
                    {CLASS_LABEL[assetClass]}
                  </p>
                  {list.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => pick(m)}
                      className={clsx(
                        'w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-surface-3 transition-colors',
                        m.id === market.id && 'bg-surface-3/80',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <MarketIcon market={m} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{m.symbol}</p>
                          <p className="text-micro text-text-dim truncate">{m.name} · ${fmtPrice(m.markPrice)}</p>
                        </div>
                      </div>
                      <span
                        className={clsx(
                          'text-xs tabular-nums font-medium shrink-0',
                          m.change24h >= 0 ? 'text-green' : 'text-red',
                        )}
                      >
                        {fmtPct(m.change24h)}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
          <div className="p-2 border-t border-border">
            <button
              type="button"
              onClick={() => { setOpen(false); setCommandOpen(true); }}
              className="w-full px-3 py-2 text-xs text-text-muted hover:text-white rounded-xl hover:bg-surface-3 transition-colors"
            >
              ⌘K quick search
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
