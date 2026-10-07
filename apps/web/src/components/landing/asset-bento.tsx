'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { ArrowUpRight } from 'lucide-react';
import type { Market, AssetClass, Candle } from '@polyperp/shared';
import { Reveal } from './reveal';
import { PriceSparkline } from './graphics/price-sparkline';

const CLASS_LABEL: Record<AssetClass, string> = {
  crypto: 'Crypto',
  equity: 'Stocks',
  index: 'Indices',
  commodity: 'Commodities',
};

const CLASS_STYLE: Record<AssetClass, { gradient: string; accent: string; border: string }> = {
  crypto: {
    gradient: 'from-green/20 via-green/5 to-transparent',
    accent: 'text-green',
    border: 'group-hover:border-green/30',
  },
  equity: {
    gradient: 'from-sky-400/15 via-sky-400/5 to-transparent',
    accent: 'text-sky-400',
    border: 'group-hover:border-sky-400/30',
  },
  index: {
    gradient: 'from-violet-400/15 via-violet-400/5 to-transparent',
    accent: 'text-violet-400',
    border: 'group-hover:border-violet-400/30',
  },
  commodity: {
    gradient: 'from-amber-400/15 via-amber-400/5 to-transparent',
    accent: 'text-amber-400',
    border: 'group-hover:border-amber-400/30',
  },
};

export function AssetBento({
  markets,
  candlesByMarket = {},
}: {
  markets: Market[];
  candlesByMarket?: Record<string, Candle[]>;
}) {
  const classes: AssetClass[] = ['crypto', 'equity', 'index', 'commodity'];

  return (
    <section className="relative border-t border-border/60 overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.12]" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-14 sm:py-24 md:py-28">
        <Reveal instant>
          <h2 className="text-2xl sm:text-4xl font-semibold tracking-display mb-8 sm:mb-12 text-center sm:text-left">
            Asset classes
          </h2>
        </Reveal>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {classes.map((assetClass, i) => {
            const group = markets.filter((m) => m.assetClass === assetClass);
            if (group.length === 0) return null;
            const style = CLASS_STYLE[assetClass];
            const lead = group[0];
            const leadCandles = candlesByMarket[lead.id] ?? [];

            return (
              <Reveal key={assetClass} delay={i * 80}>
                <Link
                  href="/markets"
                  className={clsx(
                    'group relative block landing-panel overflow-hidden h-full min-h-[160px] sm:min-h-[200px] transition-colors hover:border-brand/20',
                    style.border,
                  )}
                >
                  <div className={clsx('absolute inset-0 bg-gradient-to-br opacity-60', style.gradient)} />
                  <div className="relative p-4 sm:p-5 flex flex-col h-full">
                    <div className="flex items-start justify-between mb-2">
                      <p className={clsx('text-base sm:text-lg font-semibold', style.accent)}>
                        {CLASS_LABEL[assetClass]}
                      </p>
                      <ArrowUpRight aria-hidden="true"
                        size={16}
                        className="text-text-dim group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all"
                      />
                    </div>
                    <p className="text-micro sm:text-xs text-text-muted mb-3 leading-relaxed">
                      {group.map((m) => m.symbol).join(', ')}
                    </p>
                    <div className="mt-auto pt-2">
                      <PriceSparkline
                        candles={leadCandles}
                        id={`bento-${lead.id}`}
                        height={52}
                        className="opacity-80 group-hover:opacity-100 transition-opacity"
                      />
                      <p className="text-micro text-text-dim mt-2 tabular-nums">
                        {group.length} markets · {lead.markPrice > 0 ? `$${lead.markPrice.toLocaleString(undefined, { maximumFractionDigits: Math.min(Math.max(lead.priceDecimals ?? 2, 2), 8) })}` : '—'} {lead.symbol}
                      </p>
                    </div>
                  </div>
                </Link>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
