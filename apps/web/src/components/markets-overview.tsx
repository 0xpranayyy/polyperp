'use client';

import { Midnight } from '@/components/brand/midnight';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, BarChart3, Layers3 } from 'lucide-react';
import type { Market } from '@polyperp/shared';
import { MarketList } from '@/components/market-list';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { Skeleton } from '@/components/ui';
import { fmtPrice, fmtUsd, openInterestNotional } from '@/lib/format-market';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { MarketIcon } from '@/components/market-icon';
import { getFeatureFlags } from '@/lib/feature-flags';
import { MarketsV3 } from '@/components/markets-v3';

function Mover({ label, market, tone, loading }: { label: string; market: Market | undefined; tone: 'up' | 'down'; loading: boolean }) {
  const Icon = tone === 'up' ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="min-w-0 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 transition-colors hover:bg-white/[0.04]">
      <dt className="flex items-center gap-2 text-xs font-medium text-text-muted">
        <span className={clsx('flex h-7 w-7 items-center justify-center rounded-lg', tone === 'up' ? 'bg-green/[0.08] text-green' : 'bg-red/[0.08] text-red')}>
          <Icon aria-hidden="true" size={15} />
        </span>
        {label}
      </dt>
      <dd className="mt-4">
        {market ? (
          <Link href={`/trade/${market.id}`} className="group flex min-w-0 items-center gap-3 rounded-lg focus-ring">
            <MarketIcon market={market} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-white">{market.displaySymbol ?? market.symbol}</span>
              <span className="mt-0.5 block truncate text-xs text-text-dim">${fmtPrice(market.markPrice, market.priceDecimals)}</span>
            </span>
            <span className={clsx('font-data text-sm font-semibold tabular-nums', tone === 'up' ? 'text-green' : 'text-red')}>
              {market.change24h >= 0 ? '+' : ''}{market.change24h.toFixed(2)}%
            </span>
            <ArrowUpRight aria-hidden="true" size={14} className="text-text-dim opacity-0 transition group-hover:opacity-100" />
          </Link>
        ) : loading ? <Skeleton className="h-5 w-32" /> : <span className="text-sm text-text-dim">—</span>}
      </dd>
    </div>
  );
}

/** The server snapshot paints the market list before the live feed hydrates. */
export function MarketsOverview({ directory, initialMarkets = [] }: { directory?: ReactNode; initialMarkets?: Market[] }) {
  if (getFeatureFlags().marketsV3) return <MarketsV3 directory={directory} initialMarkets={initialMarkets} />;
  return <MarketsOverviewLegacy directory={directory} initialMarkets={initialMarkets} />;
}

function MarketsOverviewLegacy({ directory, initialMarkets }: { directory?: ReactNode; initialMarkets: Market[] }) {
  // Debounced so sorting a long table does not re-run on every tick.
  const liveMarkets = useStableMarkets(1500);
  const markets = liveMarkets.length > 0 ? liveMarkets : initialMarkets;
  const [loaded, setLoaded] = useState(markets.length > 0);
  useEffect(() => { if (markets.length > 0) setLoaded(true); }, [markets.length]);

  const summary = useMemo(() => {
    const withChange = markets.filter((m) => m.openPrice24h != null);
    const sorted = [...withChange].sort((a, b) => b.change24h - a.change24h);
    return {
      count: markets.length,
      volume: markets.reduce((s, m) => s + (m.volume24h > 0 ? m.volume24h : 0), 0),
      oi: markets.reduce((s, m) => s + openInterestNotional(m.openInterest, m.markPrice), 0),
      top: sorted[0] && sorted[0].change24h > 0 ? sorted[0] : undefined,
      bottom: sorted[sorted.length - 1] && sorted[sorted.length - 1].change24h < 0 ? sorted[sorted.length - 1] : undefined,
    };
  }, [markets]);

  const stats = [
    { label: 'Listed markets', value: summary.count ? summary.count.toLocaleString() : null, icon: Layers3 },
    { label: '24h volume', value: summary.volume > 0 ? fmtUsd(summary.volume) : summary.count ? '—' : null, icon: BarChart3 },
    { label: 'Open interest', value: summary.oi > 0 ? fmtUsd(summary.oi) : summary.count ? '—' : null, icon: BarChart3 },
  ];

  return (
    <div className="mx-auto max-w-[1320px] px-4 pb-0 pt-5 sm:px-6 sm:pt-8 md:pb-10 animate-fade-in">
      <section aria-labelledby="markets-title" className="relative isolate overflow-hidden rounded-[1.75rem] border border-white/[0.08] bg-[#080908] p-5 sm:p-7 lg:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_82%_0%,rgba(201,255,51,0.09),transparent_44%),linear-gradient(135deg,rgba(255,255,255,0.025),transparent_58%)]" />
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="max-w-2xl">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-brand">Polymarket Perps</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
              <h1 id="markets-title" className="text-3xl font-semibold tracking-[-0.045em] text-white sm:text-4xl">Markets</h1>
              <Midnight />
            </div>
            <p className="mt-2 max-w-xl text-sm leading-6 text-text-muted sm:text-base">Browse crypto, stocks, indices and commodities. Select a market to view its chart and place orders.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden rounded-full border border-white/[0.09] bg-black/30 px-3 py-1.5 text-xs text-text-muted sm:inline-flex">
              {summary.count ? `${summary.count} listed` : loaded ? 'No markets' : 'Loading markets…'}
            </span>
            <FeedStatusPill />
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-2 sm:mt-7 sm:grid-cols-3 sm:gap-3">
          {stats.map(({ label, value, icon: Icon }) => (
            <div key={label} className={clsx('flex min-h-[82px] items-center gap-3 rounded-2xl border border-white/[0.07] bg-black/25 px-3 py-3 sm:min-h-[88px] sm:px-4 sm:py-3.5', label === 'Listed markets' && 'col-span-2 sm:col-span-1')}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.035] text-text-muted">
                <Icon aria-hidden="true" size={16} />
              </span>
              <div className="min-w-0">
                <dt className="text-xs text-text-muted">{label}</dt>
                <dd className="mt-1 truncate font-data text-lg font-semibold tabular-nums text-white sm:text-xl">
                  {value ?? <Skeleton className="mt-1 h-6 w-20" />}
                </dd>
              </div>
            </div>
          ))}
        </dl>
      </section>

      <section aria-label="Market movers" className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Mover label="Top gainer · 24h" market={summary.top} tone="up" loading={!loaded} />
        <Mover label="Top loser · 24h" market={summary.bottom} tone="down" loading={!loaded} />
      </section>

      <section aria-label="Browse markets" className="mt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-white sm:text-xl">Browse markets</h2>
            <p className="mt-1 text-xs text-text-muted sm:text-sm">Compare price, daily change, funding and activity.</p>
          </div>
        </div>
        <MarketList markets={markets} loading={!loaded} />
      </section>

      <p className="mt-4 max-w-3xl text-xs leading-5 text-text-dim">
        Funding shows the current rate for each market&apos;s own interval. Positive funding means longs pay shorts.
        24h change is shown only when the venue reports a 24h opening price.
      </p>

      {directory}
    </div>
  );
}
