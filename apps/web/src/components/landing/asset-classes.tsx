'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { ArrowRight, BarChart3, Bitcoin, Building2, Gem } from 'lucide-react';
import type { AssetClass, Market } from '@polyperp/shared';
import { fmtPrice, fmtUsd } from '@/lib/format-market';
import { Reveal } from './reveal';

const CLASSES: { id: AssetClass; title: string; blurb: string; icon: typeof Bitcoin; tone: string; glow: string }[] = [
  { id: 'crypto', title: 'Crypto', blurb: 'Majors and long-tail tokens', icon: Bitcoin, tone: 'text-amber-300', glow: 'rgba(252,211,77,0.18)' },
  { id: 'equity', title: 'Stocks', blurb: 'Single-name equity perps', icon: Building2, tone: 'text-sky-300', glow: 'rgba(125,211,252,0.18)' },
  { id: 'index', title: 'Indices', blurb: 'Broad market exposure', icon: BarChart3, tone: 'text-violet-300', glow: 'rgba(196,181,253,0.18)' },
  { id: 'commodity', title: 'Commodities', blurb: 'Metals and energy', icon: Gem, tone: 'text-orange-300', glow: 'rgba(253,186,116,0.18)' },
];

/** One card per asset class with its most active markets by 24h volume. */
export function AssetClasses({ markets }: { markets: Market[] }) {
  return (
    <section aria-labelledby="asset-classes-title" className="relative">
      <div className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 sm:py-24">
        <Reveal instant>
          <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <h2 id="asset-classes-title" className="max-w-xl text-3xl font-semibold tracking-[-0.03em] sm:text-[2.75rem] sm:leading-[1.08]">
              Four asset classes, one pUSD account.
            </h2>
            <Link href="/markets" className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted transition-colors hover:text-white">
              View all markets<ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
        </Reveal>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CLASSES.map((c, i) => {
            const list = markets.filter((m) => m.assetClass === c.id);
            const top = [...list].sort((a, b) => b.volume24h - a.volume24h).slice(0, 4);
            const Icon = c.icon;
            return (
              <Reveal key={c.id} delay={i * 70}>
                <article className="surface-card surface-card--interactive relative flex h-full flex-col overflow-hidden rounded-[var(--radius-panel)] border border-border p-5">
                  <div className="relative mb-5 flex items-start justify-between">
                    <span className={clsx('flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-black/30', c.tone)}>
                      <Icon aria-hidden="true" size={18} />
                    </span>
                    <span className="rounded-full border border-white/[0.08] px-2 py-0.5 font-data text-xs tabular-nums text-text-muted">{list.length} markets</span>
                  </div>
                  <h3 className="relative text-lg font-semibold">{c.title}</h3>
                  <p className="relative mb-4 text-xs text-text-dim">{c.blurb}</p>
                  <ul className="relative mt-auto divide-y divide-white/[0.05]">
                    {top.map((m) => {
                      const known = m.openPrice24h != null;
                      const up = m.change24h >= 0;
                      return (
                        <li key={m.id}>
                          <Link href={`/trade/${m.id}`} className="group flex items-center justify-between gap-2 py-2 text-sm">
                            <span className="min-w-0">
                              <span className="block truncate font-medium transition-colors group-hover:text-brand">{m.symbol}</span>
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
