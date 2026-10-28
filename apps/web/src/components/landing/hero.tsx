'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { Candle, Market, OrderBook } from '@polyperp/shared';
import { Skeleton } from '@/components/ui';
import { fmtUsd, openInterestNotional } from '@/lib/format-market';
import { TerminalPreview } from './terminal-preview';

type HeroLine = { d: string; rising: boolean; highlight: boolean; opacity: number; delay: number };

/** Stable geometry keeps server rendering and client hydration identical. */
export function heroLineGeometry(total: number): HeroLine[] {
  const count = Math.max(0, Math.min(160, Math.round(total) || 0));
  let seed = 7;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const jitter = (amount: number) => (random() * 2 - 1) * amount;
  const risingCount = Math.ceil(count / 2);
  const create = (n: number, rising: boolean): HeroLine[] => Array.from({ length: n }, (_, i) => {
    const spread = (n < 2 ? 0 : i / (n - 1) - 0.5) * 240;
    const y0 = (rising ? 860 : 100) + spread * 0.9 + jitter(14);
    const y3 = (rising ? 40 : 860) + spread + jitter(14);
    const x0 = 200 + jitter(30);
    const x3 = 1700 + jitter(30);
    const d = `M${x0.toFixed(0)} ${y0.toFixed(0)}C${(x0 + 520 + jitter(50)).toFixed(0)} ${(y0 + jitter(25)).toFixed(0)} ${(x3 - 520 + jitter(50)).toFixed(0)} ${(y3 + jitter(25)).toFixed(0)} ${x3.toFixed(0)} ${y3.toFixed(0)}`;
    const highlight = i === Math.floor(n / 2);
    return { d, rising, highlight, opacity: highlight ? 1 : 0.3 + random() * 0.5, delay: i * 32 };
  });
  return [...create(risingCount, true), ...create(count - risingCount, false)];
}

/** The hero is a presentation of live market feeds, not a trading interface. */
export function LandingHero({
  markets,
  showcaseMarkets,
  active,
  onSelect,
  orderbook,
  candles,
  compact,
}: {
  markets: Market[];
  showcaseMarkets: Market[];
  active: Market | undefined;
  onSelect: (m: Market) => void;
  orderbook: OrderBook | null;
  candles: Candle[];
  compact: boolean;
}) {
  const ready = markets.length > 0;
  const volume = markets.reduce((s, m) => s + (m.volume24h > 0 ? m.volume24h : 0), 0);
  const oi = markets.reduce((s, m) => s + openInterestNotional(m.openInterest, m.markPrice), 0);
  const figures = [
    { label: 'Markets', value: ready ? String(markets.length) : null },
    { label: '24h volume', value: ready ? (volume > 0 ? fmtUsd(volume) : '—') : null },
    { label: 'Open interest', value: ready ? (oi > 0 ? fmtUsd(oi) : '—') : null },
  ];
  // Keep the atmospheric market field legible instead of drawing one strand per market.
  const lines = heroLineGeometry(Math.min(markets.length, 24));
  const tickers = showcaseMarkets.slice(0, 5);

  return (
    <section aria-labelledby="hero-title" className="px-hero relative isolate overflow-hidden">
      <div className="px-hero__ticker" aria-label="Live market prices">
        <div className="px-hero__ticker-inner">
          {tickers.length ? tickers.map((m) => (
            <span key={m.id} className="px-hero__ticker-item">
              <span>{(m.displaySymbol ?? m.symbol).replace(/-USD$/, '')}</span>
              <span className="font-data tabular-nums">{m.markPrice > 0 ? `$${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: m.priceDecimals ?? 2 })}` : '—'}</span>
              <span className={m.openPrice24h == null ? 'text-white/45' : m.change24h < 0 ? 'text-red' : 'text-brand'}>
                {m.openPrice24h == null ? '—' : `${m.change24h >= 0 ? '+' : ''}${m.change24h.toFixed(2)}%`}
              </span>
            </span>
          )) : <span className="text-white/45">Market data loading</span>}
          <span className="px-hero__powered">Powered by Polymarket</span>
        </div>
      </div>

      <div className="px-hero__stage">
        <svg className="px-hero__art" aria-hidden="true" viewBox="0 0 1440 960" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="px-hero-long" x1="0" x2="1440" y1="0" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#C9FF33" stopOpacity="0" />
              <stop offset=".38" stopColor="#C9FF33" stopOpacity="0" />
              <stop offset=".68" stopColor="#C9FF33" stopOpacity=".48" />
              <stop offset="1" stopColor="#C9FF33" stopOpacity=".2" />
            </linearGradient>
            <linearGradient id="px-hero-short" x1="0" x2="1440" y1="0" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#EEF0E6" stopOpacity="0" />
              <stop offset=".62" stopColor="#EEF0E6" stopOpacity=".22" />
              <stop offset="1" stopColor="#FF6257" stopOpacity=".38" />
            </linearGradient>
          </defs>
          {lines.map((line, i) => (
            <path key={i} d={line.d} pathLength="1" className="px-hero__line"
              stroke={`url(#${line.rising ? 'px-hero-long' : 'px-hero-short'})`}
              style={{ opacity: line.highlight ? 0.55 : line.opacity * 0.18, strokeWidth: line.highlight ? 2 : 1, animationDelay: `${line.delay}ms` }} />
          ))}
        </svg>

        <div className="px-hero__copy">
          <div className="px-hero__copy-inner">
            <h1 id="hero-title" className="px-hero__title">Trade perps<br /><span>on Polymarket.</span></h1>
            <p className="px-hero__description">
              Long or short crypto, stocks, indices, and commodities with no expiry. All from one trading terminal, built on Polymarket.
            </p>
            <div className="px-hero__actions">
              <Link href="/invite" className="px-hero__primary">Enter beta <ArrowUpRight aria-hidden="true" size={17} /></Link>
              <Link href="/markets" className="px-hero__secondary">Browse markets</Link>
            </div>
            <dl className="px-hero__figures">
              {figures.map((figure) => (
                <div key={figure.label}>
                  <dt>{figure.label}</dt>
                  <dd>{figure.value ?? <Skeleton className="inline-block h-4 w-12 align-middle" />}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="px-hero__console">
          {active ? (
            <TerminalPreview markets={showcaseMarkets} active={active} onSelect={onSelect} orderbook={orderbook} candles={candles} compact={compact} />
          ) : (
            <div className="rounded-[18px] border border-white/[0.09] bg-[#0b0b0b] p-5" aria-busy="true" aria-label="Loading market preview">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="mt-4 h-9 w-48" />
              <Skeleton className="mt-5 h-[300px] w-full" />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
