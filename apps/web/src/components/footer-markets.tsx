'use client';

import Link from 'next/link';
import { BarChart3, Bitcoin, Building2, CircleDollarSign } from 'lucide-react';
import type { AssetClass, Market } from '@polyperp/shared';
import { useStore } from '@/lib/store';

const GROUPS: { kind: AssetClass; label: string; Icon: typeof Bitcoin; tone: string }[] = [
  { kind: 'crypto', label: 'Crypto', Icon: Bitcoin, tone: 'text-amber-300 bg-amber-300/10 border-amber-300/20' },
  { kind: 'equity', label: 'Stocks', Icon: Building2, tone: 'text-sky-300 bg-sky-300/10 border-sky-300/20' },
  { kind: 'index', label: 'Indices', Icon: BarChart3, tone: 'text-violet-300 bg-violet-300/10 border-violet-300/20' },
  { kind: 'commodity', label: 'Commodities', Icon: CircleDollarSign, tone: 'text-orange-300 bg-orange-300/10 border-orange-300/20' },
];

function tickerLabel(market: Market) {
  return (market.displaySymbol || market.symbol).replace(/-PERP$/i, '');
}

function MarketBadge({ market, tone }: { market: Market; tone: string }) {
  const label = tickerLabel(market);
  const glyph = market.assetClass === 'crypto' && label.toUpperCase().startsWith('BTC')
    ? '₿'
    : market.assetClass === 'crypto' && label.toUpperCase().startsWith('ETH')
      ? 'Ξ'
      : label.length <= 4 ? label : label.slice(0, 3);

  return (
    <Link
      href={`/trade/${market.id}`}
      title={`${market.name} (${market.symbol})`}
      aria-label={`View ${market.name}, ${market.symbol} market`}
      className="group/badge flex flex-col items-center gap-1.5 rounded-2xl p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/70"
    >
      <span
        className={`flex h-12 w-12 items-center justify-center rounded-full border text-[11px] font-bold tracking-tight shadow-[0_8px_24px_-14px_rgba(0,0,0,0.9)] transition duration-200 group-hover/badge:-translate-y-1 group-hover/badge:rotate-6 group-hover/badge:border-brand/50 group-hover/badge:bg-brand/10 group-hover/badge:text-brand sm:h-[3.5rem] sm:w-[3.5rem] ${tone}`}
      >
        {glyph}
      </span>
      <span className="max-w-[4.5rem] truncate text-[10px] font-medium text-text-dim transition-colors group-hover/badge:text-white">
        {label}
      </span>
    </Link>
  );
}

export function FooterMarkets() {
  const markets = useStore((state) => state.markets);
  if (markets.length === 0) return null;

  const groups = GROUPS.map((group) => ({
    ...group,
    markets: markets.filter((market) => market.assetClass === group.kind),
  })).filter((group) => group.markets.length > 0);

  return (
    <section aria-labelledby="footer-markets-title" className="relative mb-10 overflow-hidden rounded-[1.75rem] border border-white/[0.1] bg-[linear-gradient(120deg,rgba(255,255,255,0.055),rgba(255,255,255,0.018)_52%,rgba(201,255,51,0.035))] p-5 shadow-[0_24px_80px_-48px_rgba(201,255,51,0.24)] sm:mb-14 sm:p-7">
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-brand/[0.09] blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 h-44 w-44 rounded-full bg-violet-400/[0.07] blur-3xl" />
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-micro uppercase tracking-eyebrow text-brand/80">Polymarket Perps</p>
          <h2 id="footer-markets-title" className="mt-1 text-xl font-semibold tracking-tight text-white sm:text-2xl">
            Pick a market to explore
          </h2>
          <p className="mt-1 text-sm text-text-muted">Each badge opens that instrument in the terminal.</p>
        </div>
        <Link href="/markets" className="inline-flex min-h-10 items-center gap-2 self-start rounded-full border border-white/10 px-4 text-sm font-medium text-text-muted transition hover:border-brand/30 hover:bg-brand/[0.06] hover:text-white sm:self-auto">
          All markets <span aria-hidden="true">↗</span>
        </Link>
      </div>

      <div className={`relative mt-6 grid grid-cols-2 gap-3 ${groups.length >= 4 ? 'lg:grid-cols-4' : groups.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
        {groups.map(({ kind, label, Icon, tone, markets: items }, groupIndex) => (
          <div
            key={kind}
            className={`rounded-2xl border border-white/[0.08] bg-white/[0.035] p-3.5 transition-transform duration-200 hover:-translate-y-0.5 hover:border-white/[0.14] sm:p-4 ${groupIndex % 2 === 0 ? 'lg:rotate-[-0.5deg]' : 'lg:rotate-[0.5deg]'}`}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`flex h-8 w-8 items-center justify-center rounded-full border ${tone}`}>
                  <Icon size={15} aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-white">{label}</h3>
              </div>
              <span className="text-micro tabular-nums text-text-dim">{items.length}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {items.slice(0, 6).map((market) => (
                <MarketBadge key={market.id} market={market} tone={tone} />
              ))}
              {items.length > 6 && (
                <Link href="/markets" className="flex h-[4.6rem] min-w-12 flex-col items-center justify-center rounded-2xl px-2 text-xs font-semibold text-text-muted transition hover:text-brand" aria-label={`Browse ${items.length - 6} more ${label.toLowerCase()} markets`}>
                  +{items.length - 6}<span className="text-[9px] font-normal">more</span>
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
