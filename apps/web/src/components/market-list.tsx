'use client';

import Link from 'next/link';
import clsx from 'clsx';
import type { Market, AssetClass } from '@polyperp/shared';
import { Badge } from './ui/card';

const TABS: { id: AssetClass | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'equity', label: 'Stocks' },
  { id: 'index', label: 'Indices' },
  { id: 'commodity', label: 'Commodities' },
];

export function MarketList({
  markets,
  activeTab,
  onTabChange,
}: {
  markets: Market[];
  activeTab: AssetClass | 'all';
  onTabChange: (tab: AssetClass | 'all') => void;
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

      <div className="border border-border rounded-2xl overflow-hidden">
        <div className="grid grid-cols-6 px-4 py-3 text-xs text-text-dim border-b border-border bg-surface">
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
            className="grid grid-cols-6 px-4 py-3.5 items-center hover:bg-surface-2 transition-colors border-b border-border last:border-0 group"
          >
            <div className="col-span-2 flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-surface-2 border border-border flex items-center justify-center text-xs font-bold group-hover:border-border-hover">
                {m.symbol.slice(0, 2)}
              </div>
              <div>
                <p className="text-sm font-medium">{m.symbol}</p>
                <p className="text-xs text-text-muted">{m.name}</p>
              </div>
              <Badge>{m.assetClass}</Badge>
            </div>
            <span className="text-right text-sm tabular-nums">
              ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
            <span className={clsx('text-right text-sm tabular-nums', m.change24h >= 0 ? 'text-green' : 'text-red')}>
              {m.change24h >= 0 ? '+' : ''}{m.change24h.toFixed(2)}%
            </span>
            <span className={clsx('text-right text-sm tabular-nums', m.fundingRate >= 0 ? 'text-red' : 'text-green')}>
              {(m.fundingRate * 100).toFixed(4)}%
            </span>
            <span className="text-right text-sm tabular-nums text-text-muted">
              ${(m.volume24h / 1e6).toFixed(1)}M
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
