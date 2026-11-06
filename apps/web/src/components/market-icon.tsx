'use client';

import { useState } from 'react';
import clsx from 'clsx';
import type { AssetClass, Market } from '@polyperp/shared';
import { POLYMARKET_ICON_URLS } from '@/lib/polymarket/market-icon-sources';

export type MarketIconSize = 'xs' | 'sm' | 'md' | 'lg';
export type MarketIconSource = { src: string; fit: 'contain' | 'cover' };

const SIZE_CLASS: Record<MarketIconSize, string> = {
  xs: 'h-5 w-5 rounded-md',
  sm: 'h-8 w-8 rounded-lg',
  md: 'h-10 w-10 rounded-[11px]',
  lg: 'h-14 w-14 rounded-2xl',
};

const FALLBACK_TONE: Record<AssetClass, string> = {
  crypto: 'bg-amber-300/10 text-amber-200',
  equity: 'bg-sky-300/10 text-sky-200',
  index: 'bg-violet-300/10 text-violet-200',
  commodity: 'bg-orange-300/10 text-orange-200',
  other: 'bg-white/[0.06] text-text-muted',
};

/** Normalize the venue ticker format without guessing aliases or market identity. */
export function normalizeMarketIconSymbol(value: string): string | null {
  const normalized = value.trim().toUpperCase().replace(/-(?:USD|USDC|USDT|PERP)$/, '');
  return /^[A-Z0-9]{1,16}$/.test(normalized) ? normalized : null;
}

export function marketIconFallbackText(value: string, size: MarketIconSize): string {
  const normalized = normalizeMarketIconSymbol(value) ?? value.trim().slice(0, 3).toUpperCase();
  return (normalized || '?').slice(0, size === 'xs' ? 2 : 3);
}

/** Resolve only explicitly verified Polymarket assets for the exact category/ticker pair. */
export function resolveMarketIconSource(assetClass: AssetClass | undefined, value: string): MarketIconSource | null {
  const symbol = normalizeMarketIconSymbol(value);
  if (!assetClass || !symbol) return null;
  const src = POLYMARKET_ICON_URLS[`${assetClass}:${symbol}`];
  if (!src) return null;
  return { src, fit: src.endsWith('.svg') ? 'contain' : 'cover' };
}

function MarketIconImage({ source }: { source: MarketIconSource }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={source.src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={clsx('absolute inset-0 h-full w-full', source.fit === 'cover' ? 'object-cover' : 'object-contain p-1')}
    />
  );
}

/** Branded square asset tile with a stable initials fallback for missing/broken artwork. */
export function MarketIcon({
  market,
  symbol,
  assetClass,
  size = 'md',
  className,
}: {
  market?: Market;
  symbol?: string;
  assetClass?: AssetClass;
  size?: MarketIconSize;
  className?: string;
}) {
  const marketSymbol = market?.displaySymbol ?? market?.symbol ?? symbol ?? '';
  const marketClass = market?.assetClass ?? assetClass;
  const fallback = marketIconFallbackText(marketSymbol, size);
  // Use the venue's stable symbol for asset identity; displaySymbol can be a
  // presentation alias (for example SP500 → USA500) and must not affect lookup.
  const source = resolveMarketIconSource(marketClass, market?.symbol ?? marketSymbol);

  return (
    <span
      className={clsx(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-white/[0.1] bg-[#17191e]',
        SIZE_CLASS[size],
        marketClass ? FALLBACK_TONE[marketClass] : 'text-white/75',
        className,
      )}
      aria-hidden="true"
    >
      <span className="text-[0.58rem] font-bold tracking-[-0.04em]">{fallback}</span>
      {source && <MarketIconImage key={`${marketClass}:${marketSymbol}`} source={source} />}
    </span>
  );
}
