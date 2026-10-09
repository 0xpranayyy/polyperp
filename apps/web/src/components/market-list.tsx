'use client';

import Link from 'next/link';
import clsx from 'clsx';
import type { Market, AssetClass } from '@polyperp/shared';
import { Badge, EmptyState, Skeleton } from '@/components/ui';
import { fmtUsd } from '@/lib/format-market';

const TABS: { id: AssetClass | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'equity', label: 'Stocks' },
  { id: 'index', label: 'Indices' },
  { id: 'commodity', label: 'Commodities' },
];


/** No reported 24h open means the change is unknown, not zero. */
function fmtChange(m: Market): string {
  if (m.openPrice24h == null) return '—';
  return `${m.change24h >= 0 ? '+' : ''}${m.change24h.toFixed(2)}%`;
}
export function MarketList({
  markets,
  activeTab,
  onTabChange,
  loading = false,
}: {
  markets: Market[];
  activeTab: AssetClass | 'all';
  onTabChange: (tab: AssetClass | 'all') => void;
  loading?: boolean;
}) {
  const filtered = activeTab === 'all'
    ? markets
    : markets.filter((m) => m.assetClass === activeTab);

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-6">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            className={clsx(
              'px-4 py-1.5 rounded-full text-sm font-medium transition-all border',
              activeTab === tab.id
                ? 'bg-white text-black border-white'
                : 'bg-transparent text-text-muted border-border hover:border-border-hover hover:text-white',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading && markets.length === 0 ? (
        <div
          role="status"
          aria-live="polite"
          aria-label="Loading markets"
          aria-busy="true"
          className="overflow-hidden rounded-[var(--radius-panel)] border border-border bg-surface/40"
        >
          <div className="hidden sm:grid grid-cols-6 gap-4 border-b border-border bg-surface px-4 py-3">
            <Skeleton className="col-span-2 h-3" />
            <Skeleton className="h-3" />
            <Skeleton className="h-3" />
            <Skeleton className="h-3" />
            <Skeleton className="h-3" />
          </div>
          <div className="divide-y divide-border">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 px-4 py-4">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                </div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
          <span className="sr-only">Loading markets…</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[var(--radius-panel)] border border-border">
          <EmptyState
            title="No markets in this category"
            description="Choose another asset category to browse available markets."
          />
        </div>
      ) : (
        <div className="border border-border rounded-[var(--radius-panel)] overflow-hidden">
          <div className="hidden sm:grid grid-cols-6 px-4 py-3 text-xs text-text-dim border-b border-border bg-surface">
            <span className="col-span-2">Market</span>
            <span className="text-right">Price</span>
            <span className="text-right">24h</span>
            <span className="text-right">Funding</span>
            <span className="text-right">Volume</span>
          </div>
          {filtered.map((m) => (
            <Link
              key={m.id}
              href={`/trade/${m.id}`}
              className="block sm:grid sm:grid-cols-6 px-4 py-3.5 hover:bg-surface-2 transition-colors border-b border-border last:border-0 group"
            >
              {/* Mobile card */}
              <div className="sm:hidden space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 shrink-0 rounded-full bg-surface-2 border border-border flex items-center justify-center text-xs font-bold">
                      {m.symbol.slice(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{m.symbol}</p>
                      <p className="text-xs text-text-muted truncate">{m.name}</p>
                    </div>
                  </div>
                  <span className="text-sm tabular-nums font-medium shrink-0">
                    ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <Badge>{m.assetClass}</Badge>
                  <div className="flex gap-3 tabular-nums">
                    <span className={clsx(m.openPrice24h == null ? 'text-text-dim' : m.change24h >= 0 ? 'text-green' : 'text-red')}>
                      {fmtChange(m)}
                    </span>
                    <span className="text-text-muted">{fmtUsd(m.volume24h)}</span>
                  </div>
                </div>
              </div>

              {/* Desktop row */}
              <div className="hidden sm:contents">
                <div className="col-span-2 flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-surface-2 border border-border flex items-center justify-center text-xs font-bold group-hover:border-border-hover">
                    {m.symbol.slice(0, 2)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium whitespace-nowrap">{m.symbol}</p>
                    <p className="text-xs text-text-muted truncate">{m.name}</p>
                  </div>
                  <span className="hidden lg:inline-flex"><Badge>{m.assetClass}</Badge></span>
                </div>
                <span className="text-right text-sm tabular-nums">
                  ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
                <span className={clsx('text-right text-sm tabular-nums', m.openPrice24h == null ? 'text-text-dim' : m.change24h >= 0 ? 'text-green' : 'text-red')}>
                  {fmtChange(m)}
                </span>
                <span className={clsx('text-right text-sm tabular-nums', m.fundingRate >= 0 ? 'text-red' : 'text-green')}>
                  {(m.fundingRate * 100).toFixed(4)}%
                </span>
                <span className="text-right text-sm tabular-nums text-text-muted">
                  {fmtUsd(m.volume24h)}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
