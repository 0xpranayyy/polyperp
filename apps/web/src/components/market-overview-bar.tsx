'use client';

import type { Market } from '@polyperp/shared';
import { FUNDING_INTERVAL_HOURS } from '@polyperp/shared';
import { Stat } from '@/components/ui/card';
import { useFundingClock } from '@/hooks/use-funding-clock';
import {
  fmtFundingRate,
  fmtPct,
  fmtPrice,
  fmtUsd,
  fundingCountdown,
  openInterestNotional,
} from '@/lib/format-market';

export function MarketOverviewBar({ market }: { market: Market }) {
  const now = useFundingClock();
  const countdown = fundingCountdown(market.nextFundingTime, now);
  const oiUsd = openInterestNotional(market.openInterest, market.markPrice);

  const stats: {
    label: string;
    value: string;
    sub?: string;
    positive?: boolean;
  }[] = [
    { label: 'Mark', value: `$${fmtPrice(market.markPrice)}` },
    { label: 'Oracle', value: `$${fmtPrice(market.indexPrice)}` },
    { label: '24h', value: fmtPct(market.change24h), positive: market.change24h >= 0 },
    { label: '24h Vol', value: fmtUsd(market.volume24h) },
    { label: 'OI', value: fmtUsd(oiUsd) },
    {
      label: `Funding / ${FUNDING_INTERVAL_HOURS}h`,
      value: fmtFundingRate(market.fundingRate),
      positive: market.fundingRate < 0,
    },
    { label: 'Funding in', value: countdown },
    { label: 'Last', value: `$${fmtPrice(market.perpPrice)}` },
  ];

  return (
    <div className="min-w-0 mt-3 sm:mt-4">
      <div className="overflow-x-auto pb-1 scrollbar-thin">
        <div className="flex min-w-max sm:min-w-0 sm:grid sm:grid-cols-4 xl:grid-cols-8 divide-x divide-border/60 rounded-xl border border-border bg-surface-2/30">
          {stats.map((s) => (
            <div key={s.label} className="px-3 sm:px-4 py-2.5 shrink-0 sm:shrink min-w-[5.5rem]">
              <Stat label={s.label} value={s.value} sub={s.sub} positive={s.positive} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
