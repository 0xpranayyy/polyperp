'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { ArrowRight } from 'lucide-react';
import type { Market, Candle } from '@polyperp/shared';
import { Button } from '@/components/ui/button';
import { Reveal } from './reveal';
import { PriceSparkline } from './graphics/price-sparkline';

function fmtVol(n: number) {
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

export function MarketsPreview({
  markets,
  candlesByMarket = {},
}: {
  markets: Market[];
  candlesByMarket?: Record<string, Candle[]>;
}) {
  const top = markets.slice(0, 6);
  const featured = top[0];
  const rest = top.slice(1);

  return (
    <section className="relative border-t border-border/60 overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.12]" />
      <div className="absolute top-0 right-0 w-[500px] h-[400px] bg-green/[0.03] blur-[120px] rounded-full pointer-events-none" />

      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-16 sm:py-24 md:py-32">
        <Reveal>
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 sm:gap-6 mb-8 sm:mb-12">
            <div>
              <p className="text-[10px] uppercase tracking-[0.25em] text-text-dim mb-3 sm:mb-4">Markets</p>
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight">
                Live prices
              </h2>
            </div>
            <Link href="/markets" className="shrink-0">
              <Button variant="secondary" className="group w-full sm:w-auto">
                All markets
                <ArrowRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
              </Button>
            </Link>
          </div>
        </Reveal>

        <div className="grid lg:grid-cols-3 gap-3 sm:gap-4">
          {featured && (
            <Reveal className="lg:col-span-2 lg:row-span-2">
              <Link
                href={`/trade/${featured.id}`}
                className="block relative glass gradient-border rounded-2xl p-5 sm:p-8 h-full min-h-[300px] hover:bg-white/[0.03] transition-all duration-500 group overflow-hidden"
              >
                <div
                  className={clsx(
                    'absolute inset-0 opacity-40 group-hover:opacity-60 transition-opacity',
                    featured.change24h >= 0
                      ? 'bg-gradient-to-br from-green/10 via-transparent to-transparent'
                      : 'bg-gradient-to-br from-red/10 via-transparent to-transparent',
                  )}
                />
                <div className="relative flex flex-col h-full">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3 sm:gap-4">
                      <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-surface-2 border border-border flex items-center justify-center text-sm sm:text-base font-bold group-hover:scale-105 transition-transform">
                        {featured.symbol.slice(0, 2)}
                      </div>
                      <div>
                        <p className="text-lg sm:text-xl font-semibold">{featured.symbol}</p>
                        <p className="text-xs sm:text-sm text-text-dim capitalize">{featured.name}</p>
                      </div>
                    </div>
                    <span
                      className={clsx(
                        'text-xs sm:text-sm font-medium tabular-nums px-2.5 py-1 rounded-full',
                        featured.change24h >= 0 ? 'bg-green/10 text-green' : 'bg-red/10 text-red',
                      )}
                    >
                      {featured.change24h >= 0 ? '+' : ''}
                      {featured.change24h.toFixed(2)}%
                    </span>
                  </div>
                  <p className="text-3xl sm:text-5xl font-semibold tabular-nums tracking-tight mb-1">
                    ${featured.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </p>
                  <p className="text-xs sm:text-sm text-text-dim mb-4">
                    Vol {fmtVol(featured.volume24h)} · OI {fmtVol(featured.openInterest)} · {featured.maxLeverage}x · Funding {(featured.fundingRate * 100).toFixed(4)}%
                  </p>
                  <div className="mt-auto -mx-2">
                    <PriceSparkline
                      candles={candlesByMarket[featured.id] ?? []}
                      id={`feat-${featured.id}`}
                      height={100}
                      showGrid
                    />
                  </div>
                </div>
              </Link>
            </Reveal>
          )}

          <div className="lg:contents">
            <div className="flex lg:grid lg:col-span-1 lg:grid-cols-1 gap-3 sm:gap-4 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0 snap-x snap-mandatory scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
              {rest.map((m, i) => (
                <Reveal key={m.id} delay={(i + 1) * 60} className="snap-start shrink-0 w-[260px] sm:w-[280px] lg:w-auto">
                  <Link
                    href={`/trade/${m.id}`}
                    className="block glass gradient-border rounded-2xl p-4 sm:p-5 h-full hover:bg-white/[0.03] hover:scale-[1.02] transition-all duration-300 group overflow-hidden"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-surface-2 border border-border flex items-center justify-center text-[10px] font-bold">
                          {m.symbol.slice(0, 2)}
                        </div>
                        <div>
                          <p className="text-sm font-medium">{m.symbol}</p>
                          <p className="text-[10px] text-text-dim capitalize">{m.assetClass}</p>
                        </div>
                      </div>
                      <span
                        className={clsx(
                          'text-[10px] font-medium tabular-nums px-1.5 py-0.5 rounded-full',
                          m.change24h >= 0 ? 'bg-green/10 text-green' : 'bg-red/10 text-red',
                        )}
                      >
                        {m.change24h >= 0 ? '+' : ''}
                        {m.change24h.toFixed(2)}%
                      </span>
                    </div>
                    <p className="text-xl font-semibold tabular-nums mb-2">
                      ${m.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </p>
                    <PriceSparkline
                      candles={candlesByMarket[m.id] ?? []}
                      id={`card-${m.id}`}
                      height={44}
                    />
                    <p className="text-[10px] text-text-dim mt-2">
                      Vol {fmtVol(m.volume24h)} · Funding {(m.fundingRate * 100).toFixed(4)}%
                    </p>
                  </Link>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
