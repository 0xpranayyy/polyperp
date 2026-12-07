'use client';

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Star } from 'lucide-react';
import type { Market } from '@polyperp/shared';
import { MarketSwitcher } from '@/components/market-switcher';
import { PriceAlertButton } from '@/components/price-alert-button';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { useFundingClock } from '@/hooks/use-funding-clock';
import { useWatchlist } from '@/lib/watchlist';
import {
  fmtFundingRate,
  fmtPrice,
  fmtUsd,
  fundingCountdown,
  openInterestNotional,
} from '@/lib/format-market';

/** Flash green/red on a mark-price tick; keyed so each tick restarts it. */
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
 * Phone market bar: switcher, live mark price, 24h change and feed state.
 *
 * Kept deliberately short because the terminal sticks it to the top of the
 * screen — the price has to stay visible while the tabs underneath change,
 * and every row here is a row the chart does not get.
 */
export function MobileMarketBar({ market }: { market: Market }) {
  const starred = useWatchlist((s) => s.ids.includes(market.id));
  const toggleWatchlist = useWatchlist((s) => s.toggle);
  const flash = useTickFlash(market.markPrice);
  const hasChange = market.openPrice24h != null;
  const up = market.change24h >= 0;
  const dp = market.priceDecimals ?? 2;

  return (
    <div aria-label={`${market.symbol} market`} className="px-0.5 pt-1">
      <div className="flex items-center gap-1">
        {/* The switcher is the title of this screen, so it gets the width;
            price and change sit below, where they can be set in a size worth
            reading at arm's length. */}
        <div className="min-w-0 flex-1">
          <MarketSwitcher market={market} />
        </div>
        <PriceAlertButton market={market} />
        <button
          type="button"
          onClick={() => toggleWatchlist(market.id)}
          aria-pressed={starred}
          aria-label={starred ? `Remove ${market.symbol} from favorites` : `Add ${market.symbol} to favorites`}
          className={clsx(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors focus-ring',
            starred ? 'text-amber-300' : 'text-text-dim',
          )}
        >
          <Star aria-hidden="true" size={16} fill={starred ? 'currentColor' : 'none'} />
        </button>
      </div>

      <div className="mt-1.5 flex items-baseline gap-2">
        <p
          key={flash?.n ?? 0}
          className={clsx(
            'font-data text-[1.6rem] font-semibold leading-none tracking-tight tabular-nums',
            flash?.dir === 'up' && 'price-flash-up',
            flash?.dir === 'down' && 'price-flash-down',
          )}
          aria-label={`Mark price $${fmtPrice(market.markPrice, dp)}`}
        >
          ${fmtPrice(market.markPrice, dp)}
        </p>
        <span
          className={clsx(
            'font-data text-sm font-medium tabular-nums',
            !hasChange ? 'text-text-dim' : up ? 'text-green' : 'text-red',
          )}
          title="24h change"
        >
          {hasChange ? `${up ? '+' : ''}${market.change24h.toFixed(2)}%` : '—'}
        </span>
        <FeedStatusPill className="ml-auto shrink-0" />
      </div>
    </div>
  );
}

/**
 * Venue stats as one horizontally scrollable strip.
 *
 * A wrapping grid changes height as values change and shifts the chart under
 * the reader's thumb; a single row cannot. Values the venue does not report
 * render as "—", never as a guessed zero.
 */
export function MobileMarketStats({ market }: { market: Market }) {
  const now = useFundingClock();
  const dp = market.priceDecimals ?? 2;
  const oiUsd = openInterestNotional(market.openInterest, market.markPrice);

  const stats: { label: string; value: string; tone?: 'up' | 'down' }[] = [
    {
      label: `Funding / ${market.fundingIntervalHours ?? 1}h`,
      value: fmtFundingRate(market.fundingRate),
      tone: market.fundingRate > 0 ? 'down' : market.fundingRate < 0 ? 'up' : undefined,
    },
    { label: 'Next funding', value: fundingCountdown(market.nextFundingTime, now) },
    { label: 'Oracle', value: market.indexPrice > 0 ? `$${fmtPrice(market.indexPrice, dp)}` : '—' },
    { label: 'Last', value: market.perpPrice > 0 ? `$${fmtPrice(market.perpPrice, dp)}` : '—' },
    { label: '24h volume', value: market.volume24h > 0 ? fmtUsd(market.volume24h) : '—' },
    { label: 'Open interest', value: oiUsd > 0 ? fmtUsd(oiUsd) : '—' },
    { label: 'Max leverage', value: `${market.maxLeverage}×` },
  ];

  return (
    <dl aria-label="Market statistics" className="-mx-2 flex gap-1.5 overflow-x-auto scrollbar-none px-2">
      {stats.map((s) => (
        <div key={s.label} className="shrink-0 rounded-lg border border-white/[0.055] bg-white/[0.02] px-2.5 py-1.5">
          <dt className="whitespace-nowrap text-[10px] text-text-dim">{s.label}</dt>
          <dd
            className={clsx(
              'mt-0.5 whitespace-nowrap font-data text-xs font-medium tabular-nums',
              s.tone === 'up' ? 'text-green' : s.tone === 'down' ? 'text-red' : 'text-white',
            )}
          >
            {s.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
