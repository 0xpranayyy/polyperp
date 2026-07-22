'use client';

import { useMemo } from 'react';
import type { Candle, Market } from '@polyperp/shared';
import { FUNDING_INTERVAL_HOURS } from '@polyperp/shared';
import { StatRow } from '@/components/ui/card';
import { useFundingClock } from '@/hooks/use-funding-clock';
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

export function MarketOverviewPanel({
  market,
  candles,
}: {
  market: Market;
  candles: Candle[];
}) {
  const now = useFundingClock();
  const range24h = useMemo(() => {
    if (candles.length === 0) return null;
    const highs = candles.map((c) => c.high);
    const lows = candles.map((c) => c.low);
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
          label={`Funding ${FUNDING_INTERVAL_HOURS}h`}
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

      <p className="text-[10px] uppercase tracking-wider text-text-dim px-3 pt-4 pb-1">Specs</p>
      <OverviewSection>
        <StatRow label="Max lev" value={`${market.maxLeverage}x`} />
        <StatRow label="Tick" value={String(market.tickSize)} />
        <StatRow label="Min size" value={String(market.minOrderSize)} />
        <StatRow label="Class" value={market.assetClass} />
      </OverviewSection>
    </div>
  );
}
