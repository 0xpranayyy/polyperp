'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ArrowUpDown, Search, SearchX, SlidersHorizontal, Star } from 'lucide-react';
import type { Market, AssetClass } from '@polyperp/shared';
import { EmptyState, Skeleton, Tabs } from '@/components/ui';
import { MarketIcon } from '@/components/market-icon';
import { fmtFundingRate, fmtPrice, fmtUsd, openInterestNotional } from '@/lib/format-market';
import { useWatchlist } from '@/lib/watchlist';
import { annualizedFunding, applyScreen, DEFAULT_SCREEN, PRESETS, type Screen } from '@/lib/screener';

type Category = AssetClass | 'all' | 'watchlist';
type SortKey = 'symbol' | 'price' | 'change' | 'funding' | 'oi' | 'volume' | 'leverage';

const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'watchlist', label: 'Starred' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'equity', label: 'Stocks' },
  { id: 'index', label: 'Indices' },
  { id: 'commodity', label: 'Commodities' },
  { id: 'other', label: 'Other' },
];

const CLASS_LABEL: Record<AssetClass, string> = { crypto: 'Crypto', equity: 'Stock', index: 'Index', commodity: 'Commodity', other: 'Other' };

const COLUMNS: { key: SortKey; label: string; align: 'left' | 'right'; className?: string }[] = [
  { key: 'symbol', label: 'Market', align: 'left' },
  { key: 'price', label: 'Price', align: 'right' },
  { key: 'change', label: '24h change', align: 'right' },
  { key: 'funding', label: 'Funding', align: 'right', className: 'hidden lg:flex' },
  { key: 'oi', label: 'Open interest', align: 'right', className: 'hidden lg:flex' },
  { key: 'volume', label: '24h volume', align: 'right' },
  { key: 'leverage', label: 'Max leverage', align: 'right', className: 'hidden xl:flex' },
];
const GRID = 'grid grid-cols-[2.2fr_1.1fr_0.8fr_1fr] lg:grid-cols-[2.2fr_1.1fr_0.8fr_0.9fr_1.1fr_1fr] xl:grid-cols-[2.2fr_1.1fr_0.8fr_0.9fr_1.1fr_1fr_0.7fr] items-center gap-3 data-grid-columns';

/** No reported 24h open means the change is unknown, not zero. */
function fmtChange(m: Market): string {
  if (m.openPrice24h == null) return '—';
  return `${m.change24h >= 0 ? '+' : ''}${m.change24h.toFixed(2)}%`;
}

function sortValue(m: Market, key: SortKey): number | string {
  switch (key) {
    case 'symbol': return m.symbol;
    case 'price': return m.markPrice;
    // Unknown change sorts last in either direction.
    case 'change': return m.openPrice24h == null ? Number.NEGATIVE_INFINITY : m.change24h;
    case 'funding': return m.fundingRate;
    case 'oi': return openInterestNotional(m.openInterest, m.markPrice);
    case 'volume': return m.volume24h;
    case 'leverage': return m.maxLeverage;
  }
}

function StarButton({ id, symbol }: { id: string; symbol: string }) {
  const starred = useWatchlist((s) => s.ids.includes(id));
  const toggle = useWatchlist((s) => s.toggle);
  return (
    <button
      type="button"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(id); }}
      aria-pressed={starred}
      aria-label={starred ? `Remove ${symbol} from starred` : `Star ${symbol}`}
      className={clsx('hit-44 flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors focus-ring',
        starred ? 'text-amber-300' : 'text-text-ghost hover:text-text-muted')}
    >
      <Star aria-hidden="true" size={14} fill={starred ? 'currentColor' : 'none'} />
    </button>
  );
}

export function MarketList({ markets, loading = false }: { markets: Market[]; loading?: boolean }) {
  const [category, setCategory] = useState<Category>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'volume', dir: 'desc' });
  const [screen, setScreen] = useState<Screen>(DEFAULT_SCREEN);
  const [screenOpen, setScreenOpen] = useState(false);
  const screenActive = screen.preset !== 'none' || screen.minVolume > 0 || screen.minOpenInterest > 0 || screen.hideCloseOnly;
  const watch = useWatchlist((s) => s.ids);
  const hydrate = useWatchlist((s) => s.hydrate);
  useEffect(() => { hydrate(); }, [hydrate]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: markets.length, watchlist: markets.filter((m) => watch.includes(m.id)).length };
    for (const m of markets) c[m.assetClass] = (c[m.assetClass] ?? 0) + 1;
    return c;
  }, [markets, watch]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets.filter((m) =>
      (category === 'all' || (category === 'watchlist' ? watch.includes(m.id) : m.assetClass === category))
      && (!q || m.symbol.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || (m.displaySymbol ?? '').toLowerCase().includes(q)));
    const screened = applyScreen(list, screen);
    if (screened) return screened;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir;
      if (va === vb) return a.symbol.localeCompare(b.symbol);
      // Unknown values (−∞) stay at the bottom regardless of direction.
      if (va === Number.NEGATIVE_INFINITY) return 1;
      if (vb === Number.NEGATIVE_INFINITY) return -1;
      return ((va as number) - (vb as number)) * dir;
    });
  }, [markets, category, query, sort, watch, screen]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'symbol' ? 'asc' : 'desc' }));

  return (
    <div>
      <div className="surface-card mb-3 rounded-2xl border border-white/[0.07] p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="-mx-3 overflow-x-auto px-3 scrollbar-none sm:-mx-4 sm:px-4 lg:mx-0 lg:px-0">
            <Tabs
              label="Market category"
              active={category}
              onChange={(id) => setCategory(id as Category)}
              tabs={CATEGORIES.map((c) => ({ id: c.id, label: `${c.label}${counts[c.id] != null && !loading ? ` · ${counts[c.id] ?? 0}` : ''}` }))}
            />
          </div>
          <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-2 lg:flex lg:items-center">
            <button type="button" aria-expanded={screenOpen} aria-controls="market-screener" onClick={() => setScreenOpen((o) => !o)}
              className={clsx('flex h-10 shrink-0 items-center gap-2 rounded-[var(--radius-control)] border px-3 text-sm transition-colors focus-ring',
                screenActive ? 'border-brand/40 bg-brand/[0.08] text-white' : 'border-white/[0.09] bg-white/[0.03] text-text-muted hover:text-white')}>
              <SlidersHorizontal aria-hidden="true" size={14} />Screener{screenActive && <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-label="active" />}
            </button>
            {/* Mobile has no column headers, so sorting lives beside the screener. */}
            <label className="col-start-2 row-start-1 lg:hidden">
              <span className="sr-only">Sort markets</span>
              <select
                value={`${sort.key}:${sort.dir}`}
                onChange={(e) => { const [key, dir] = e.target.value.split(':'); setSort({ key: key as SortKey, dir: dir as 'asc' | 'desc' }); }}
                className="h-10 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-3 text-sm text-white focus:border-brand/50 focus:outline-none"
              >
                <option value="volume:desc">Volume</option>
                <option value="change:desc">Top gainers</option>
                <option value="change:asc">Top losers</option>
                <option value="oi:desc">Open interest</option>
                <option value="funding:desc">Funding</option>
                <option value="symbol:asc">Name</option>
              </select>
            </label>
            <label className="relative col-span-2 min-w-0 lg:col-span-1 lg:w-64 lg:flex-none">
              <span className="sr-only">Search markets</span>
              <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-dim" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or ticker"
                className="h-10 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] pl-9 pr-3 text-sm text-white placeholder:text-text-dim transition-[border-color,box-shadow] focus:border-brand/50 focus:shadow-[0_0_0_4px_rgba(201,255,51,0.08)] focus:outline-none"
              />
            </label>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-3 text-xs">
          <span className="font-medium text-white" role="status" aria-live="polite">
            {loading && markets.length === 0
              ? <span className="font-normal text-text-muted">Loading markets…</span>
              : <>{rows.length} <span className="font-normal text-text-muted">of {markets.length} markets</span></>}
          </span>
          {!(loading && markets.length === 0) && <span className="text-right text-text-dim">
            {screen.preset !== 'none' ? `Ranked: ${PRESETS.find((preset) => preset.id === screen.preset)?.label}` : `Sorted by ${COLUMNS.find((column) => column.key === sort.key)?.label.toLowerCase()}`}
          </span>}
        </div>
      </div>

      {screenOpen && (
        <div id="market-screener" className="surface-card mb-4 rounded-[var(--radius-panel)] border border-border p-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Screener presets">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" title={p.hint} aria-pressed={screen.preset === p.id}
                onClick={() => setScreen((s) => ({ ...s, preset: s.preset === p.id ? 'none' : p.id }))}
                className={clsx('rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-ring',
                  screen.preset === p.id ? 'border-white bg-white text-black' : 'border-white/[0.12] text-text-muted hover:text-white')}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3 text-xs">
            {([
              ['minVolume', '24h volume at least', [0, 1e5, 1e6, 1e7]],
              ['minOpenInterest', 'Open interest at least', [0, 1e5, 1e6, 1e7]],
            ] as const).map(([key, label, opts]) => (
              <label key={key} className="flex flex-col gap-1 text-text-muted">
                {label}
                <select value={screen[key]} onChange={(e) => setScreen((s) => ({ ...s, [key]: Number(e.target.value) }))}
                  className="h-9 rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-2 text-sm text-white focus:border-brand/50 focus:outline-none">
                  {opts.map((v) => <option key={v} value={v}>{v === 0 ? 'Any' : fmtUsd(v)}</option>)}
                </select>
              </label>
            ))}
            <label className="flex min-h-9 items-center gap-2 text-text-muted">
              <input type="checkbox" className="h-4 w-4 accent-white" checked={screen.hideCloseOnly} onChange={(e) => setScreen((s) => ({ ...s, hideCloseOnly: e.target.checked }))} />
              Hide close-only markets
            </label>
            <span className="ml-auto text-text-dim" role="status">{rows.length} market{rows.length === 1 ? '' : 's'}{screen.preset !== 'none' ? ', ranked by the preset' : ''}</span>
            {screenActive && <button type="button" onClick={() => setScreen(DEFAULT_SCREEN)} className="text-text-muted underline-offset-4 hover:text-white hover:underline focus-ring rounded">Reset</button>}
          </div>
          <p className="mt-3 text-[11px] text-text-dim">Funding shows the rate per funding interval; hover a rate for its simple annualized value. Positive funding means longs pay shorts.</p>
        </div>
      )}

      {loading && markets.length === 0 ? (
        <div role="status" aria-live="polite" aria-busy="true" className="surface-card overflow-hidden rounded-[var(--radius-panel)] border border-border">
          <div className="divide-y divide-border">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 px-4 py-4">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-3 w-28" /><Skeleton className="h-3 w-16" /></div>
                </div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
          <span className="sr-only">Loading markets…</span>
        </div>
      ) : rows.length === 0 ? (
        <div className="surface-card rounded-[var(--radius-panel)] border border-border">
          {category === 'watchlist' && !query
            ? <EmptyState icon={Star} title="No starred markets yet" description="Tap the star on any market to keep it here." />
            : <EmptyState icon={SearchX} title="No markets match" description="Try another name, ticker or category." />}
        </div>
      ) : (
        <div className="surface-card overflow-hidden rounded-[var(--radius-panel)] border border-white/[0.08] shadow-[0_18px_50px_rgba(0,0,0,0.22)]">
          <div role="group" aria-label="Sort markets" className={clsx('hidden md:grid border-b border-white/[0.07] bg-white/[0.025] py-3 pl-11 pr-4', GRID)}>
            {COLUMNS.map((c) => {
              const active = sort.key === c.key;
              const Icon = !active ? ArrowUpDown : sort.dir === 'desc' ? ArrowDown : ArrowUp;
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Sort by ${c.label}${active ? (sort.dir === 'desc' ? ', highest first' : ', lowest first') : ''}`}
                  onClick={() => toggleSort(c.key)}
                  className={clsx(
                    'group items-center gap-1 text-xs transition-colors focus-ring rounded',
                    c.className ?? 'flex',
                    c.align === 'right' ? 'justify-end' : 'justify-start',
                    active ? 'text-white' : 'text-text-dim hover:text-text-muted',
                  )}
                >
                  {c.label}
                  <Icon aria-hidden="true" size={11} className={clsx(!active && 'opacity-0 group-hover:opacity-60')} />
                </button>
              );
            })}
          </div>

          <ul className="divide-y divide-white/[0.055]">
            {rows.map((m) => {
              const up = m.change24h >= 0;
              const known = m.openPrice24h != null;
              const oi = openInterestNotional(m.openInterest, m.markPrice);
              return (
                <li key={m.id} className="group relative">
                  <Link href={`/trade/${m.id}`} className="block py-3.5 pl-11 pr-4 transition-colors hover:bg-white/[0.035] focus-ring sm:py-4">
                    {/* Mobile card */}
                    <div className="flex items-center justify-between gap-3 md:hidden">
                      <div className="flex min-w-0 items-center gap-3">
                        <MarketIcon market={m} size="lg" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{m.symbol}</p>
                          <p className="truncate text-xs text-text-muted">{m.name}</p>
                          <p className="truncate text-[10px] text-text-dim">{m.volume24h > 0 ? `${fmtUsd(m.volume24h)} vol · ` : ''}{m.maxLeverage}× max</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-data text-sm font-medium tabular-nums">${fmtPrice(m.markPrice, m.priceDecimals)}</p>
                        <p className={clsx('font-data text-xs tabular-nums', !known ? 'text-text-dim' : up ? 'text-green' : 'text-red')}>{fmtChange(m)}</p>
                      </div>
                    </div>
                    {/* Desktop row */}
                    <div className={clsx('hidden md:grid', GRID)}>
                      <div className="flex min-w-0 items-center gap-3">
                        <MarketIcon market={m} size="lg" />
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 text-sm font-semibold">
                            <span className="whitespace-nowrap">{m.symbol}</span>
                            <span className="hidden xl:inline text-xs font-normal text-text-dim">{CLASS_LABEL[m.assetClass]}</span>
                          </p>
                          <p className="truncate text-xs text-text-dim">{m.name}</p>
                        </div>
                      </div>
                      <span className="text-right font-data text-sm tabular-nums">${fmtPrice(m.markPrice, m.priceDecimals)}</span>
                      <span className="text-right">
                        <span className={clsx('inline-block rounded-md px-1.5 py-0.5 font-data text-xs font-medium tabular-nums',
                          !known ? 'text-text-dim' : up ? 'bg-green/10 text-green' : 'bg-red/10 text-red')}>
                          {fmtChange(m)}
                        </span>
                      </span>
                      <span title={`${(annualizedFunding(m.fundingRate, m.fundingIntervalHours) * 100).toFixed(2)}% annualized`} className={clsx('hidden lg:block text-right font-data text-xs tabular-nums',
                        m.fundingRate > 0 ? 'text-red' : m.fundingRate < 0 ? 'text-green' : 'text-text-muted')}>
                        {fmtFundingRate(m.fundingRate)}
                      </span>
                      <span className="hidden lg:block text-right font-data text-sm tabular-nums text-text-muted">{oi > 0 ? fmtUsd(oi) : '—'}</span>
                      <span className="text-right font-data text-sm tabular-nums text-text-muted">{m.volume24h > 0 ? fmtUsd(m.volume24h) : '—'}</span>
                      <span className="hidden xl:block text-right font-data text-xs tabular-nums text-text-muted">{m.maxLeverage}×</span>
                    </div>
                  </Link>
                  {/* Star sits over the row, outside the link, so it has its own focus target. */}
                  <span className="absolute left-2 top-1/2 -translate-y-1/2">
                    <StarButton id={m.id} symbol={m.symbol} />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
