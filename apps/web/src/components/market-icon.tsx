'use client';

import { useState } from 'react';
import clsx from 'clsx';
import type { AssetClass, Market } from '@polyperp/shared';

const POLYMARKET_ENTITY_CDN = 'https://polymarket.com/static/images/entities';
const POLYMARKET_UPLOADS = 'https://polymarket-upload.s3.us-east-2.amazonaws.com';

type IconSource = { key: string; urls: readonly string[] };

/** Exact Perps ticker → Polymarket entity-file key, scoped by instrument category. */
const ENTITY_KEYS: Readonly<Record<AssetClass, Readonly<Record<string, string>>>> = {
  crypto: {
    AAVE: 'aave', ADA: 'ada', ARB: 'arb', AVAX: 'avax', BNB: 'bnb', BTC: 'btc',
    DOGE: 'doge', ENA: 'ena', ETH: 'eth', ETHFI: 'ethfi', FARTCOIN: 'fartcoin',
    HYPE: 'hype', JUP: 'jup', KAITO: 'kaito', KPEPE: 'kpepe', KSHIB: 'kshib',
    LDO: 'ldo', LINK: 'link', LIT: 'lit', LTC: 'ltc', MORPHO: 'morpho', NEAR: 'near',
    ONDO: 'ondo', PENDLE: 'pendle', PONS: 'pons', PRL: 'prl', PUMP: 'pump',
    SUI: 'sui', SOL: 'sol', TAO: 'tao', UNI: 'uni', USELESS: 'useless', VIRTUAL: 'virtual',
    VVV: 'vvv', WLD: 'wld', XMR: 'xmr', XPL: 'xpl', XRP: 'xrp', ZEC: 'zec', ZRO: 'zro',
    CASHCAT: 'cashcat',
  },
  equity: {
    AAPL: 'aapl', AMZN: 'amzn', AMD: 'amd', ARM: 'arm', ASML: 'asml', AVGO: 'avgo',
    BABA: 'baba', CBRS: 'cbrs', COIN: 'coin', CRCL: 'crcl', CRWV: 'crwv', CXMT: 'cxmt',
    DELL: 'dell', GOOG: 'googl', HOOD: 'hood', INTC: 'intc', LITE: 'lite', META: 'meta',
    MRVL: 'mrvl', MSFT: 'msft', MSTR: 'mstr', MU: 'mu', NBIS: 'nbis', NVDA: 'nvda',
    ORCL: 'orcl', PLTR: 'pltr', QCOM: 'qcom', RKLB: 'rklb', SAMSUNG: 'samsung',
    SNDK: 'sndk', SPCX: 'spcx', STRC: 'strc', TSM: 'tsm', TSLA: 'tsla', UNITREE: 'unitree',
    ZM: 'zm', SKHY: 'skhy', SKHYNIX: 'skhynix',
  },
  index: {
    DRAM: 'dram', EWY: 'ewy', NAS100: 'nas100', NCLD: 'ncld', SOXL: 'soxl', SP500: 'sp500',
  },
  commodity: {
    BRENTOIL: 'brentoil', GOLD: 'gold', SILVER: 'silver', WTIOIL: 'wtioil',
  },
};

const iconSourceCache = new Map<string, IconSource | null>();
const resolvedUrlCache = new Map<string, string>();

function canonicalSymbol(market: Market): string | null {
  const candidate = (market.displaySymbol ?? market.symbol).trim().toUpperCase();
  const normalized = candidate.replace(/-(?:USD|USDC|USDT|PERP)$/, '');
  return /^[A-Z0-9]{1,16}$/.test(normalized) ? normalized : null;
}

function resolveIcon(market: Market): IconSource | null {
  const symbol = canonicalSymbol(market);
  if (!symbol) return null;
  const cacheKey = `${market.assetClass}:${symbol}`;
  if (iconSourceCache.has(cacheKey)) return iconSourceCache.get(cacheKey) ?? null;

  const key = ENTITY_KEYS[market.assetClass]?.[symbol];
  if (!key) {
    iconSourceCache.set(cacheKey, null);
    return null;
  }

  // These source paths were confirmed from Polymarket Perps cards. The remaining
  // variants stay within the exact symbol's entity files and are tried on error.
  const confirmedSource: Partial<Record<string, string>> = {
    'crypto:BTC': `${POLYMARKET_UPLOADS}/BTC+fullsize.png`,
    'crypto:ETH': `${POLYMARKET_UPLOADS}/ETH+fullsize.jpg`,
    'equity:AAPL': `${POLYMARKET_ENTITY_CDN}/aapl-dark.svg`,
    'equity:GOOG': `${POLYMARKET_ENTITY_CDN}/googl.svg`,
    'equity:NVDA': `${POLYMARKET_ENTITY_CDN}/nvda-dark.svg`,
    'equity:ORCL': `${POLYMARKET_ENTITY_CDN}/orcl-light.svg`,
    'equity:PLTR': `${POLYMARKET_ENTITY_CDN}/pltr-light.svg`,
    'equity:SNDK': `${POLYMARKET_ENTITY_CDN}/sndk.svg`,
    'equity:TSLA': `${POLYMARKET_ENTITY_CDN}/tsla.svg`,
    'index:NAS100': `${POLYMARKET_ENTITY_CDN}/nas100.jpg`,
    'index:SP500': `${POLYMARKET_ENTITY_CDN}/sp500.png`,
    'commodity:GOLD': `${POLYMARKET_ENTITY_CDN}/gold.png`,
    'commodity:SILVER': `${POLYMARKET_ENTITY_CDN}/silver.png`,
  };
  const confirmed = confirmedSource[cacheKey];
  const variants = market.assetClass === 'equity'
    ? [`${key}-dark.svg`, `${key}-light.svg`, `${key}.svg`, `${key}.png`, `${key}.jpg`]
    : market.assetClass === 'index' || market.assetClass === 'commodity'
      ? [`${key}.png`, `${key}.jpg`, `${key}.svg`]
      : [`${key}.svg`, `${key}.png`, `${key}.jpg`];
  const cachedUrl = resolvedUrlCache.get(cacheKey);
  const urls = [...new Set([cachedUrl, confirmed, ...variants.map((file) => `${POLYMARKET_ENTITY_CDN}/${file}`)]
    .filter((url): url is string => Boolean(url)))];
  const source = { key: cacheKey, urls };
  iconSourceCache.set(cacheKey, source);
  return source;
}

function InitialsFallback({ market, className }: { market: Market; className: string }) {
  const symbol = canonicalSymbol(market) ?? market.symbol;
  return (
    <span className={clsx('flex h-full w-full items-center justify-center text-[11px] font-bold', className)} aria-hidden="true">
      {symbol.slice(0, 3)}
    </span>
  );
}

function MarketIconImage({ cacheKey, urls }: { cacheKey: string; urls: readonly string[] }) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  if (sourceIndex >= urls.length) return null;
  return (
    // Native lazy loading is used for small externally hosted logos; no image transform is needed.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={urls[sourceIndex]}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => { resolvedUrlCache.set(cacheKey, urls[sourceIndex]); setLoaded(true); }}
      onError={() => { setLoaded(false); setSourceIndex((index) => index + 1); }}
      className={clsx('absolute inset-0 h-full w-full object-contain p-[5px] transition-opacity duration-150', loaded ? 'opacity-100' : 'opacity-0')}
    />
  );
}

/** Polymarket Perps asset mark for an exact ticker/type pair, with initials fallback. */
export function MarketIcon({ market, className }: { market: Market; className?: string }) {
  const source = resolveIcon(market);
  const tone: Record<AssetClass, string> = {
    crypto: 'text-amber-300 bg-amber-300/10',
    equity: 'text-sky-300 bg-sky-300/10',
    index: 'text-violet-300 bg-violet-300/10',
    commodity: 'text-orange-300 bg-orange-300/10',
  };

  return (
    <span className={clsx('relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/[0.12] bg-[#171717]', className)}>
      <InitialsFallback market={market} className={tone[market.assetClass]} />
      {source && <MarketIconImage key={source.key} cacheKey={source.key} urls={source.urls} />}
    </span>
  );
}
