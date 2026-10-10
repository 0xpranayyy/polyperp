'use client';

import { useMemo } from 'react';
import type { Candle, Market } from '@polyperp/shared';
import { StatRow } from '@/components/ui';
import { useFundingClock } from '@/hooks/use-funding-clock';
import { FundingHistory } from '@/components/funding-history';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { marketSlug } from '@/lib/market-slug';
import {
  fmtFundingRate,
  fmtPct,
  fmtPriceCompact,
  fmtUsd,
  fundingCountdown,
  openInterestNotional,
} from '@/lib/format-market';

function OverviewSection({ children }: { children: React.ReactNode }) {
  return <div className="divide-y divide-border/60 px-3 pt-1">{children}</div>;
}

/** Drop float noise (0.00013000000000000002 → 0.00013) without padding zeros. */
const clean = (v: number, decimals: number) => String(Number(v.toFixed(decimals)));

export function MarketOverviewPanel({
  market,
  candles,
}: {
  market: Market;
  candles: Candle[];
}) {
  const now = useFundingClock();
  const range24h = useMemo(() => {
    // The chart loads several days of candles; only the last 24h count here.
    const since = Date.now() - 86_400_000;
    const recent = candles.filter((c) => c.time >= since);
    if (recent.length === 0) return null;
    const highs = recent.map((c) => c.high);
    const lows = recent.map((c) => c.low);
    return { high: Math.max(...highs), low: Math.min(...lows) };
  }, [candles]);

  const oiUsd = openInterestNotional(market.openInterest, market.markPrice);
  const spread = Math.abs(market.markPrice - market.indexPrice);
  const spreadBps = market.indexPrice > 0 ? (spread / market.indexPrice) * 10_000 : 0;
  const price = (n: number) => `$${fmtPriceCompact(n)}`;

  return (
    <div className="overflow-y-auto h-full min-h-0 pb-2">
      <OverviewSection>
        <StatRow label="Mark" value={price(market.markPrice)} />
        <StatRow label="Oracle" value={price(market.indexPrice)} />
        <StatRow label="Last" value={price(market.perpPrice)} />
        <StatRow label="24h" value={fmtPct(market.change24h)} positive={market.change24h >= 0} />
        <StatRow label="Volume" value={fmtUsd(market.volume24h)} />
        <StatRow label="OI" value={fmtUsd(oiUsd)} />
        <StatRow
          label={`Funding ${market.fundingIntervalHours ?? 1}h`}
          value={fmtFundingRate(market.fundingRate)}
          positive={market.fundingRate < 0}
        />
        <StatRow label="Next funding" value={fundingCountdown(market.nextFundingTime, now)} />
        {range24h && (
          <>
            <StatRow label="24h high" value={price(range24h.high)} />
            <StatRow label="24h low" value={price(range24h.low)} />
          </>
        )}
        <StatRow label="Basis" value={`${spreadBps.toFixed(1)} bps`} sub={price(spread)} />
      </OverviewSection>

      <p className="px-3 pt-4 pb-1 text-xs text-text-dim">Funding, last 7 days</p>
      <FundingHistory market={market} />

      <p className="px-3 pt-4 pb-1 text-xs text-text-dim">Contract specs</p>
      <OverviewSection>
        <StatRow label="Max lev" value={`${market.maxLeverage}x`} />
        <StatRow label="Tick" value={clean(market.tickSize, market.priceDecimals ?? 8)} />
        <StatRow label="Min size" value={clean(market.minOrderSize, market.quantityDecimals ?? 8)} />
        <StatRow label="Class" value={market.assetClass} />
      </OverviewSection>
      <Link href={`/markets/${marketSlug(market)}`} className="mx-3 mt-3 inline-flex items-center gap-1 text-xs text-text-muted transition-colors hover:text-white">
        About this market<ChevronRight aria-hidden="true" size={12} />
      </Link>
    </div>
  );
}
