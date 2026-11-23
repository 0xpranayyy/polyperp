'use client';

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Star } from 'lucide-react';
import type { Market } from '@polyperp/shared';
import { MarketSwitcher } from '@/components/market-switcher';
import { PriceAlertButton } from '@/components/price-alert-button';
import { useFundingClock } from '@/hooks/use-funding-clock';
import { useWatchlist } from '@/lib/watchlist';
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
  const starred = useWatchlist((s) => s.ids.includes(market.id));
  const toggleWatchlist = useWatchlist((s) => s.toggle);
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
      <div className="flex flex-col gap-2.5 p-3 sm:p-3 xl:flex-row xl:items-center xl:gap-5">
        <div className="flex min-w-0 flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between xl:gap-5">
          <div className="flex min-w-0 items-center gap-2">
            <MarketSwitcher market={market} />
            <PriceAlertButton market={market} />
            <button
              type="button"
              onClick={() => toggleWatchlist(market.id)}
              aria-pressed={starred}
              aria-label={starred ? `Remove ${market.symbol} from favorites` : `Add ${market.symbol} to favorites`}
              title={starred ? 'Remove from favorites' : 'Add to favorites'}
              className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.025] transition-colors focus-ring', starred ? 'text-amber-300' : 'text-text-dim hover:text-white')}
            >
              <Star aria-hidden="true" size={16} fill={starred ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="flex min-w-0 items-end justify-between gap-2 xl:items-center xl:justify-start xl:gap-2.5">
            <div className="min-w-0">
              <span className="mb-1 block text-[9px] font-semibold uppercase tracking-[0.14em] text-text-dim xl:mb-0.5">Mark price</span>
              <p
                key={flash?.n ?? 0}
                className={clsx(
                  'font-data text-[1.65rem] sm:text-[1.8rem] xl:text-[1.65rem] font-semibold tracking-tight tabular-nums leading-none',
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

        <dl tabIndex={0} aria-label="Market statistics" className="focus-ring grid min-w-0 grid-cols-3 gap-1 xl:flex xl:flex-1 xl:justify-between">
          {stats.map((s) => (
            <div key={s.label} className="min-w-0 rounded-lg border border-white/[0.055] bg-white/[0.02] px-2 py-1.5 xl:shrink-0 xl:border-0 xl:bg-transparent xl:px-2 xl:py-1.5">
              <dt className="truncate text-[10px] text-text-dim xl:text-[11px] xl:whitespace-nowrap">{s.label}</dt>
              <dd className={clsx(
                'mt-0.5 truncate font-data text-[11px] font-medium tabular-nums sm:text-xs xl:text-[13px] xl:whitespace-nowrap',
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
