'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { ArrowRight } from 'lucide-react';
import type { AssetClass, Market } from '@polyperp/shared';
import { fmtPrice, fmtUsd } from '@/lib/format-market';
import { Reveal } from './reveal';

const CLASSES: { id: AssetClass; title: string; blurb: string }[] = [
  { id: 'crypto', title: 'Crypto', blurb: 'Majors and long-tail tokens' },
  { id: 'equity', title: 'Stocks', blurb: 'Single-name equity perps' },
  { id: 'index', title: 'Indices', blurb: 'Broad market exposure' },
  { id: 'commodity', title: 'Commodities', blurb: 'Metals and energy' },
];

/** One card per asset class with its most active markets by 24h volume. */
export function AssetClasses({ markets }: { markets: Market[] }) {
  return (
    <section aria-labelledby="asset-classes-title" className="border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1240px] px-4 py-24 sm:px-8 sm:py-32">
        <Reveal instant>
          <div className="mb-12 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <h2 id="asset-classes-title" className="max-w-[640px] text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.035em] sm:text-[2.9rem]">
              Four asset classes, one pUSD account.
            </h2>
            <Link href="/markets" className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted transition-colors hover:text-white">
              View all markets<ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CLASSES.map((c) => {
            const list = markets.filter((m) => m.assetClass === c.id);
            const top = [...list].sort((a, b) => b.volume24h - a.volume24h).slice(0, 4);
            return (
              <Reveal key={c.id}>
                <article className="surface-card surface-card--interactive relative flex h-full flex-col overflow-hidden rounded-[var(--radius-panel)] border border-border p-5">
                  <div className="relative flex items-baseline justify-between gap-2">
                    <h3 className="text-lg font-semibold">{c.title}</h3>
                    <span className="font-data text-xs tabular-nums text-text-dim">{list.length} markets</span>
                  </div>
                  <p className="relative mb-4 text-xs text-text-dim">{c.blurb}</p>
                  <ul className="relative mt-auto divide-y divide-white/[0.05]">
                    {top.map((m) => {
                      const known = m.openPrice24h != null;
                      const up = m.change24h >= 0;
                      return (
                        <li key={m.id}>
                          <Link href={`/trade/${m.id}`} className="group flex items-center justify-between gap-2 py-2 text-sm">
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-white/85 transition-colors group-hover:text-white">{m.symbol}</span>
                              <span className="block text-[11px] text-text-dim tabular-nums">{m.volume24h > 0 ? `${fmtUsd(m.volume24h)} vol` : '—'}</span>
                            </span>
                            <span className="shrink-0 text-right">
                              <span className="block font-data text-xs tabular-nums">${fmtPrice(m.markPrice, m.priceDecimals)}</span>
                              <span className={clsx('block font-data text-[11px] tabular-nums', !known ? 'text-text-dim' : up ? 'text-green' : 'text-red')}>
                                {known ? `${up ? '+' : ''}${m.change24h.toFixed(2)}%` : '—'}
                              </span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                    {top.length === 0 && <li className="py-3 text-xs text-text-dim">No markets listed right now.</li>}
                  </ul>
                </article>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
