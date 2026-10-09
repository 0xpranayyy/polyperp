'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { TrendingDown, TrendingUp } from 'lucide-react';
import type { Market } from '@polyperp/shared';
import { MarketList } from '@/components/market-list';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { Card, PageHeader, Skeleton } from '@/components/ui';
import { fmtUsd, openInterestNotional } from '@/lib/format-market';
import { useStableMarkets } from '@/hooks/use-stable-markets';

function Mover({ label, market, tone }: { label: string; market: Market | undefined; tone: 'up' | 'down' }) {
  const Icon = tone === 'up' ? TrendingUp : TrendingDown;
  return (
    <div className="min-w-0 px-4 py-3.5">
      <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim">
        <Icon aria-hidden="true" size={12} className={tone === 'up' ? 'text-green' : 'text-red'} />{label}
      </dt>
      <dd className="mt-1">
        {market ? (
          <Link href={`/trade/${market.id}`} className="flex items-baseline gap-2 hover:underline underline-offset-4">
            <span className="truncate text-sm font-semibold">{market.symbol}</span>
            <span className={clsx('font-data text-xs font-medium tabular-nums', tone === 'up' ? 'text-green' : 'text-red')}>
              {market.change24h >= 0 ? '+' : ''}{market.change24h.toFixed(2)}%
            </span>
          </Link>
        ) : <span className="text-sm text-text-dim">—</span>}
      </dd>
    </div>
  );
}

export default function MarketsPage() {
  // Debounced so sorting a long table does not re-run on every tick.
  const markets = useStableMarkets(1500);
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

  return (
    <div className="max-w-[1280px] mx-auto px-4 py-8 pb-24 md:pb-8 animate-fade-in">
      <PageHeader
        eyebrow="Polymarket Perps"
        title="Markets"
        description="Perpetual futures on crypto, stocks, indices and commodities. Select a market to open it in the terminal."
        actions={<FeedStatusPill />}
      />

      <Card padding={false} className="mb-6">
        <dl className="grid grid-cols-2 md:grid-cols-5 md:divide-x divide-white/[0.06]">
          {[
            { label: 'Markets', value: summary.count ? summary.count.toLocaleString() : null },
            { label: '24h volume', value: summary.volume > 0 ? fmtUsd(summary.volume) : summary.count ? '—' : null },
            { label: 'Open interest', value: summary.oi > 0 ? fmtUsd(summary.oi) : summary.count ? '—' : null },
          ].map(({ label, value }, i) => (
            // On two columns the first tile spans the row so the five tiles pair up evenly.
            <div key={label} className={clsx('px-4 py-3.5', i === 0 && 'col-span-2 md:col-span-1')}>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim">{label}</dt>
              <dd className="mt-1 font-data text-lg font-semibold tabular-nums">{value ?? <Skeleton className="mt-1 h-5 w-16" />}</dd>
            </div>
          ))}
          <Mover label="Top gainer" market={summary.top} tone="up" />
          <Mover label="Top loser" market={summary.bottom} tone="down" />
        </dl>
      </Card>

      <MarketList markets={markets} loading={!loaded} />

      <p className="mt-4 text-xs text-text-dim">
        Funding shows the current rate for each market&apos;s own interval. Positive funding means longs pay shorts.
        24h change is shown only when the venue reports a 24h opening price.
      </p>
    </div>
  );
}
