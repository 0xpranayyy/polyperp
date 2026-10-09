'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { AssetClass, Market } from '@polyperp/shared';
import { fmtPrice, fmtUsd } from '@/lib/format-market';
import { Reveal } from './reveal';

const CLASSES: { id: AssetClass; title: string; blurb: string }[] = [
  { id: 'crypto', title: 'Crypto', blurb: 'Majors and long-tail' },
  { id: 'equity', title: 'Stocks', blurb: 'Single-name equity perps' },
  { id: 'index', title: 'Indices', blurb: 'Broad market exposure' },
  { id: 'commodity', title: 'Commodities', blurb: 'Metals and energy' },
];

const hasChange = (m: Market) => m.openPrice24h != null && Number.isFinite(m.change24h);

/** Every market in the class as one stripe, sorted and shaded by 24h change. */
function HeatStrip({ list, title }: { list: Market[]; title: string }) {
  const sorted = [...list].sort((a, b) => (hasChange(a) ? a.change24h : 0) - (hasChange(b) ? b.change24h : 0));
  const maxAbs = Math.max(0.01, ...list.filter(hasChange).map((m) => Math.abs(m.change24h)));
  const up = list.filter((m) => hasChange(m) && m.change24h >= 0).length;
  const down = list.filter((m) => hasChange(m) && m.change24h < 0).length;
  return (
    <div>
      <div className="flex h-7 gap-[2px] overflow-hidden rounded-[6px]" role="img"
        aria-label={`${title}: ${down} markets down and ${up} up over 24 hours`}>
        {sorted.map((m) => {
          const known = hasChange(m);
          const strength = known ? Math.sqrt(Math.abs(m.change24h) / maxAbs) : 0;
          return (
            <span key={m.id} title={`${m.symbol} ${known ? `${m.change24h >= 0 ? '+' : ''}${m.change24h.toFixed(2)}%` : '—'}`}
              className={clsx('min-w-[2px] flex-1', !known ? 'bg-white/[0.08]' : m.change24h >= 0 ? 'bg-green' : 'bg-red')}
              style={{ opacity: known ? 0.25 + strength * 0.75 : 1 }} />
          );
        })}
      </div>
      <p className="mt-2 flex justify-between font-data text-[11.5px] tabular-nums">
        <span className="text-red/80">{down} down</span>
        <span className="text-green/80">{up} up</span>
      </p>
    </div>
  );
}

/** A bar centred at zero: how big this market's 24h move is within its class. */
function ChangeBar({ change, maxAbs }: { change: number | null; maxAbs: number }) {
  const w = change == null ? 0 : Math.min(50, (Math.abs(change) / maxAbs) * 50);
  return (
    <span aria-hidden className="relative block h-[3px] w-full rounded-full bg-white/[0.06]">
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/20" />
      {change != null && (
        <span className={clsx('absolute inset-y-0 rounded-full', change >= 0 ? 'left-1/2 bg-green/80' : 'right-1/2 bg-red/80')}
          style={{ width: `${Math.max(1.5, w)}%` }} />
      )}
    </span>
  );
}

/** One card per asset class: a heat strip of every market, then the most active by 24h volume. */
export function AssetClasses({ markets }: { markets: Market[] }) {
  return (
    <section aria-labelledby="asset-classes-title" className="border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1240px] px-4 py-24 sm:px-8 sm:py-32">
        <Reveal instant>
          <div className="mb-12 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="asset-classes-title" className="max-w-[640px] text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.035em] sm:text-[2.9rem]">
                Four asset classes, one pUSD account.
              </h2>
              <p className="mt-4 max-w-[520px] text-[16px] leading-relaxed text-white/55">
                Each strip is every market in the class, sorted by today&apos;s move. Below it, the most active markets by 24h volume.
              </p>
            </div>
            <Link href="/markets" className="group inline-flex shrink-0 items-center gap-1.5 text-[15px] font-medium text-white/75 transition-colors hover:text-white">
              View all {markets.length} markets<ArrowRight aria-hidden="true" size={15} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CLASSES.map((c) => {
            const list = markets.filter((m) => m.assetClass === c.id);
            const top = [...list].sort((a, b) => b.volume24h - a.volume24h).slice(0, 4);
            const volume = list.reduce((s, m) => s + (m.volume24h > 0 ? m.volume24h : 0), 0);
            const maxAbs = Math.max(0.01, ...top.filter(hasChange).map((m) => Math.abs(m.change24h)));
            return (
              <Reveal key={c.id} className="h-full">
                <article className="flex h-full flex-col overflow-hidden rounded-[18px] border border-white/[0.09] bg-white/[0.015] transition-colors hover:border-white/[0.16]">
                  <header className="border-b border-white/[0.06] bg-[#0b0b0b] p-5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-[19px] font-semibold tracking-[-0.02em]">{c.title}</h3>
                      <span className="font-data text-[12px] tabular-nums text-white/40">{list.length} markets</span>
                    </div>
                    <p className="mt-0.5 flex justify-between gap-2 text-[12.5px] text-white/45">
                      <span className="truncate">{c.blurb}</span>
                      <span className="shrink-0 whitespace-nowrap font-data tabular-nums">{volume > 0 ? `${fmtUsd(volume)} vol` : ''}</span>
                    </p>
                    <div className="mt-5"><HeatStrip list={list} title={c.title} /></div>
                  </header>

                  <ul className="flex-1 px-2 py-2">
                    {top.map((m) => {
                      const known = hasChange(m);
                      const up = m.change24h >= 0;
                      return (
                        <li key={m.id}>
                          <Link href={`/trade/${m.id}`}
                            className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-[12px] px-3 py-3 transition-colors hover:bg-white/[0.04] focus-ring">
                            <span className="min-w-0">
                              <span className="flex items-center gap-1 truncate text-[14px] font-medium text-white/90">
                                <span className="truncate">{/-USD$/.test(m.symbol) ? <>{m.symbol.replace(/-USD$/, '')}<span className="text-white/30">/USD</span></> : m.symbol}</span>
                                <ArrowUpRight aria-hidden="true" size={13} className="text-white/0 transition-colors group-hover:text-white/60" />
                              </span>
                              <span className="block font-data text-[11.5px] tabular-nums text-white/35">{m.volume24h > 0 ? `${fmtUsd(m.volume24h)} vol` : '—'}</span>
                            </span>
                            <span className="text-right">
                              <span className="block font-data text-[13.5px] tabular-nums text-white">${fmtPrice(m.markPrice, m.priceDecimals)}</span>
                              <span className={clsx('block font-data text-[11.5px] tabular-nums', !known ? 'text-white/35' : up ? 'text-green' : 'text-red')}>
                                {known ? `${up ? '+' : ''}${m.change24h.toFixed(2)}%` : '—'}
                              </span>
                            </span>
                            <span className="col-span-2"><ChangeBar change={known ? m.change24h : null} maxAbs={maxAbs} /></span>
                          </Link>
                        </li>
                      );
                    })}
                    {top.length === 0 && <li className="px-3 py-4 text-[13px] text-white/40">No markets listed right now.</li>}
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
