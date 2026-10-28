'use client';

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { Market } from '@polyperp/shared';
import { MarketSwitcher } from '@/components/market-switcher';
import { PriceAlertButton } from '@/components/price-alert-button';
import { useFundingClock } from '@/hooks/use-funding-clock';
import {
  fmtFundingRate,
  fmtPrice,
  fmtUsd,
  fundingCountdown,
  openInterestNotional,
} from '@/lib/format-market';

/** Flash green/red when the mark price ticks; keyed so each tick restarts the animation. */
function useTickFlash(price: number) {
  const prev = useRef(price);
  const [flash, setFlash] = useState<{ dir: 'up' | 'down'; n: number } | null>(null);
  useEffect(() => {
    if (price !== prev.current && prev.current > 0 && price > 0) {
      setFlash((f) => ({ dir: price > prev.current ? 'up' : 'down', n: (f?.n ?? 0) + 1 }));
    }
    prev.current = price;
  }, [price]);
  return flash;
}

/**
 * Terminal header: market switcher, the live mark price with its 24h change,
 * and the venue's market stats, in one panel. Values the venue does not
 * report render as "—" rather than a guessed zero.
 */
export function MarketHeader({ market }: { market: Market }) {
  const now = useFundingClock();
  const flash = useTickFlash(market.markPrice);
  const hasChange = market.openPrice24h != null;
  const up = market.change24h >= 0;
  const dp = market.priceDecimals ?? 2;
  const oiUsd = openInterestNotional(market.openInterest, market.markPrice);

  const stats: { label: string; value: string; tone?: 'up' | 'down' }[] = [
    { label: 'Oracle', value: market.indexPrice > 0 ? `$${fmtPrice(market.indexPrice, dp)}` : '—' },
    { label: 'Last', value: market.perpPrice > 0 ? `$${fmtPrice(market.perpPrice, dp)}` : '—' },
    { label: '24h volume', value: market.volume24h > 0 ? fmtUsd(market.volume24h) : '—' },
    { label: 'Open interest', value: oiUsd > 0 ? fmtUsd(oiUsd) : '—' },
    {
      label: `Funding / ${market.fundingIntervalHours ?? 1}h`,
      value: fmtFundingRate(market.fundingRate),
      tone: market.fundingRate > 0 ? 'down' : market.fundingRate < 0 ? 'up' : undefined,
    },
    { label: 'Next funding', value: fundingCountdown(market.nextFundingTime, now) },
  ];

  return (
    <section aria-label={`${market.symbol} market`} className="terminal-panel relative overflow-visible">
      <div className="flex flex-col gap-3 p-2.5 sm:p-3 xl:flex-row xl:items-center xl:gap-5">
        <div className="flex items-center justify-between gap-3 xl:justify-start xl:gap-5">
          <div className="flex items-center gap-2">
            <MarketSwitcher market={market} />
            <PriceAlertButton market={market} />
          </div>
          <div className="flex items-center gap-2.5 text-right xl:text-left">
            <div className="min-w-0">
              <span className="mb-0.5 block text-[9px] font-semibold uppercase tracking-[0.14em] text-text-dim">Mark price</span>
              <p
                key={flash?.n ?? 0}
                className={clsx(
                  'font-data text-xl sm:text-[1.65rem] font-semibold tracking-tight tabular-nums leading-none',
                  flash?.dir === 'up' && 'price-flash-up',
                  flash?.dir === 'down' && 'price-flash-down',
                )}
                aria-label={`Mark price $${fmtPrice(market.markPrice, dp)}`}
              >
                ${fmtPrice(market.markPrice, dp)}
              </p>
            </div>
            <span
              className={clsx(
                'font-data text-sm font-medium tabular-nums',
                !hasChange ? 'text-text-dim' : up ? 'text-green' : 'text-red',
              )}
              title="24h change"
            >
              {hasChange ? `${up ? '+' : ''}${market.change24h.toFixed(2)}%` : '—'}
            </span>
          </div>
        </div>

        <div className="hidden xl:block h-9 w-px bg-border" aria-hidden />

        <dl tabIndex={0} className="focus-ring flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-none pr-6 [mask-image:linear-gradient(to_right,#000_85%,transparent)] xl:pr-0 xl:[mask-image:none] xl:justify-between">
          {stats.map((s) => (
            <div key={s.label} className="shrink-0 rounded-[calc(var(--radius-control)-4px)] px-2.5 py-1.5 xl:px-2">
              <dt className="text-[11px] text-text-dim whitespace-nowrap">{s.label}</dt>
              <dd className={clsx(
                'mt-0.5 font-data text-[13px] font-medium tabular-nums whitespace-nowrap',
                s.tone === 'up' ? 'text-green' : s.tone === 'down' ? 'text-red' : 'text-white',
              )}>
                {s.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
