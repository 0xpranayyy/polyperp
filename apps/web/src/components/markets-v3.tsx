'use client';

import { Midnight } from '@/components/brand/midnight';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import {
  ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight, BarChart3,
  ChevronRight, Layers3, Search, SlidersHorizontal, Star, TrendingUp,
} from 'lucide-react';
import type { Candle, Market } from '@polyperp/shared';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { MarketIcon } from '@/components/market-icon';
import { EmptyState, Skeleton, Tabs } from '@/components/ui';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { api } from '@/lib/api';
import { fmtFundingRate, fmtPrice, fmtUsd, openInterestNotional } from '@/lib/format-market';
import { useFeedStatus } from '@/lib/feed-status';
import { useStore } from '@/lib/store';
import { useWatchlist } from '@/lib/watchlist';
import {
  chartPoints, computeMarketMovers, computeMarketOverview, filterMarkets,
  fundingAprPercent, hasKnownChange, hasKnownVolume, hasTicker, heatmapColor, nextFundingCountdown,
  nextMarketSort, sortMarkets, type MarketCategory, type MarketChip, type MarketSort,
  type MarketSortKey,
} from '@/lib/markets-v3-model';

type View = 'table' | 'heatmap';

const CATEGORIES: { id: MarketCategory; label: string; assetClass?: Market['assetClass'] }[] = [
  { id: 'all', label: 'All' },
  { id: 'starred', label: 'Starred' },
  { id: 'crypto', label: 'Crypto', assetClass: 'crypto' },
  { id: 'equity', label: 'Stocks', assetClass: 'equity' },
  { id: 'index', label: 'Indices', assetClass: 'index' },
  { id: 'commodity', label: 'Commodities', assetClass: 'commodity' },
  { id: 'pre_ipo', label: 'Pre-IPO' },
  { id: 'other', label: 'Other', assetClass: 'other' },
];

function marketClassLabel(market: Market): string {
  if (market.venueCategory === 'pre_ipo') return 'Pre-IPO';
  return { crypto: 'Crypto', equity: 'Stock', index: 'Index', commodity: 'Commodity', other: 'Other' }[market.assetClass];
}

const CHIPS: { id: MarketChip; label: string; title?: string }[] = [
  { id: 'gainers', label: 'Gainers' },
  { id: 'losers', label: 'Losers' },
  { id: 'highFunding', label: 'High funding', title: 'Upper quartile of listed markets by absolute annualized funding rate' },
  { id: 'negativeFunding', label: 'Negative funding' },
  { id: 'leverage50', label: '50× leverage' },
];

const SORT_COLUMNS: { key: MarketSortKey; label: string }[] = [
  { key: 'symbol', label: 'Market' }, { key: 'price', label: 'Mark price' },
  { key: 'change', label: '24h change' }, { key: 'funding', label: 'Funding' },
  { key: 'oi', label: 'Open interest' }, { key: 'volume', label: '24h volume' },
  { key: 'leverage', label: 'Leverage' },
];

function formatChange(market: Market): string {
  if (!hasKnownChange(market)) return '—';
  return `${market.change24h > 0 ? '+' : ''}${market.change24h.toFixed(2)}%`;
}

function formatFundingApr(market: Market): string {
  const apr = fundingAprPercent(market);
  return apr == null ? '—' : `${apr > 0 ? '+' : ''}${apr.toFixed(2)}% APR`;
}

function fundingIntervalLabel(market: Market): string {
  const hours = market.fundingIntervalHours;
  if (!hours || hours <= 0) return 'interval unavailable';
  return `${hours}h interval`;
}

function StarControl({ market, compact = false }: { market: Market; compact?: boolean }) {
  const starred = useWatchlist((state) => state.ids.includes(market.id));
  const toggle = useWatchlist((state) => state.toggle);
  return (
    <button type="button" onClick={(event) => { event.stopPropagation(); toggle(market.id); }}
      aria-label={starred ? `Remove ${market.displaySymbol ?? market.symbol} from starred` : `Star ${market.displaySymbol ?? market.symbol}`}
      aria-pressed={starred}
      className={clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-text-dim transition-colors hover:bg-white/[0.05] hover:text-white focus-ring', compact && 'h-9 w-9')}>
      <Star size={15} fill={starred ? 'currentColor' : 'none'} className={starred ? 'text-amber-300' : ''} aria-hidden="true" />
    </button>
  );
}

function PriceStrip({ markets, onSelect }: { markets: Market[]; onSelect: (market: Market) => void }) {
  const items = useMemo(() => [...markets].filter(hasTicker).sort((a, b) => Number(hasKnownVolume(b)) - Number(hasKnownVolume(a)) || b.volume24h - a.volume24h).slice(0, 8), [markets]);
  if (!items.length) return null;
  return (
    <div className="-mx-4 overflow-x-auto border-y border-white/[0.06] sm:-mx-6 lg:-mx-8">
      <div className="mx-auto flex h-10 min-w-max max-w-[1560px] items-center gap-5 px-4 sm:gap-7 sm:px-6 lg:px-8" aria-label="Markets by 24-hour volume">
        {items.map((market) => (
          <button key={market.id} type="button" onClick={() => onSelect(market)}
            className="flex min-h-10 items-center gap-2 whitespace-nowrap rounded-md text-xs transition-colors hover:text-brand focus-ring">
            <span className="font-semibold text-text-muted">{market.displaySymbol ?? market.symbol}</span>
            <span className="font-data tabular-nums text-white">{fmtPrice(market.markPrice, market.priceDecimals)}</span>
            <span className={clsx('font-data tabular-nums', !hasKnownChange(market) ? 'text-text-dim' : market.change24h >= 0 ? 'text-green' : 'text-red')}>
              {formatChange(market)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MetricCard({ label, value, note, loading, icon: Icon }: {
  label: string; value: string | null; note?: string; loading: boolean; icon: typeof BarChart3;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-white/[0.07] bg-[#0b0b0b] p-4 sm:p-5">
      <div className="flex items-center gap-2 text-xs text-text-muted">
        <Icon size={14} aria-hidden="true" />{label}
      </div>
      <div className="mt-3 font-data text-xl font-semibold tabular-nums text-white sm:text-2xl">
        {loading ? <Skeleton className="h-7 w-24" /> : value ?? '—'}
      </div>
      {note && <p className="mt-1 text-xs text-text-dim">{note}</p>}
    </div>
  );
}

function MoverCard({ title, markets, metric }: { title: string; markets: Market[]; metric: 'change' | 'funding' }) {
  const router = useRouter();
  return (
    <section className="min-w-0 rounded-2xl border border-white/[0.07] bg-[#0b0b0b] p-4" aria-label={title}>
      <h3 className="text-xs font-medium text-text-muted">{title}</h3>
      {markets.length ? (
        <ol className="mt-3 space-y-1">
          {markets.map((market, index) => {
            const value = metric === 'change' ? formatChange(market) : formatFundingApr(market);
            const positive = metric === 'change' ? market.change24h >= 0 : (fundingAprPercent(market) ?? 0) >= 0;
            return (
              <li key={market.id}>
                <button type="button" onClick={() => router.push(`/trade/${market.id}`)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-left transition-colors hover:bg-white/[0.035] focus-ring">
                  <span className="w-4 text-[11px] text-text-dim">{index + 1}</span>
                  <MarketIcon market={market} size="xs" />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-white">{market.displaySymbol ?? market.symbol}</span>
                  <span className={clsx('font-data text-xs tabular-nums', metric === 'change' && positive ? 'text-green' : metric === 'change' ? 'text-red' : 'text-text-muted')}>{value}</span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : <p className="mt-3 text-xs text-text-dim">Unavailable until market data arrives.</p>}
    </section>
  );
}

function MarketHeatmap({ markets, selectedId, onSelect, loading, unavailable }: {
  markets: Market[]; selectedId: string | null; onSelect: (market: Market) => void; loading: boolean; unavailable: boolean;
}) {
  if (!markets.length && loading) return <div className="grid grid-cols-[repeat(auto-fill,minmax(138px,1fr))] gap-1" role="status" aria-label="Loading markets">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="min-h-[92px] rounded-xl" />)}</div>;
  if (!markets.length && unavailable) return <EmptyState icon={Search} title="Market data unavailable" description="Polymarket has not supplied its instrument list. PerpsX is retrying the feed; no market values are being estimated." />;
  if (!markets.length) return <EmptyState icon={Search} title="No markets match these filters" description="Clear or change a filter to see more markets." />;
  const ranked = [...markets].sort((a, b) => b.volume24h - a.volume24h);
  const maxVolume = Math.max(...ranked.filter(hasKnownVolume).map((market) => market.volume24h), 0);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(138px,1fr))] gap-1 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]" aria-label="Market change heatmap">
      {ranked.map((market, index) => {
        const featured = index < 2;
        const change = hasKnownChange(market) ? market.change24h : null;
        return (
          <button key={market.id} type="button" onClick={() => onSelect(market)} aria-pressed={selectedId === market.id}
            className={clsx('relative flex min-h-[92px] flex-col justify-between overflow-hidden rounded-xl border p-3 text-left transition-[filter,box-shadow] hover:brightness-110 focus-ring',
              featured && 'sm:col-span-2 sm:row-span-2 sm:min-h-[184px]', index >= 2 && index < 6 && 'sm:col-span-2',
              selectedId === market.id ? 'border-brand shadow-[inset_0_0_0_1px_rgba(198,244,50,0.55)]' : 'border-white/[0.08]')} style={{ backgroundColor: heatmapColor(change) }}>
            <div className="flex items-start justify-between gap-2">
              <MarketIcon market={market} size={featured ? 'md' : 'sm'} />
              <span className="rounded-full bg-black/25 px-2 py-1 text-[11px] text-white/80">{market.maxLeverage}×</span>
            </div>
            <div className="mt-3 min-w-0">
              <div className="truncate text-sm font-semibold text-white">{market.displaySymbol ?? market.symbol}</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-data text-xs tabular-nums text-white/80">{fmtPrice(market.markPrice, market.priceDecimals)}</span>
                <span className="font-data text-xs font-medium tabular-nums text-white">{change == null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(2)}%`}</span>
              </div>
              {hasKnownVolume(market) && maxVolume > 0 && <div className="mt-2 h-1 overflow-hidden rounded-full bg-black/25"><div className="h-full rounded-full bg-white/60" style={{ width: `${Math.max(2, (market.volume24h / maxVolume) * 100)}%` }} /></div>}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function MarketTable({ markets, selectedId, sort, onSort, onSelect, onOpen, loading, unavailable }: {
  markets: Market[]; selectedId: string | null; sort: MarketSort; onSort: (key: MarketSortKey) => void;
  onSelect: (market: Market) => void; onOpen: (market: Market) => void; loading: boolean; unavailable: boolean;
}) {
  if (!markets.length && loading) return <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b0b0b] p-4" role="status" aria-label="Loading markets"><div className="space-y-3">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-12 w-full rounded-lg" />)}</div></div>;
  if (!markets.length && unavailable) return <EmptyState icon={Search} title="Market data unavailable" description="Polymarket has not supplied its instrument list. PerpsX is retrying the feed; no market values are being estimated." />;
  if (!markets.length) return <EmptyState icon={Search} title="No markets match these filters" description="Clear or change a filter to see more markets." />;
  const maxVolume = Math.max(...markets.filter(hasKnownVolume).map((market) => market.volume24h), 0);
  const grid = 'grid min-w-[1020px] grid-cols-[42px_minmax(190px,1.7fr)_minmax(100px,1fr)_minmax(95px,.85fr)_minmax(130px,1.1fr)_minmax(115px,1fr)_minmax(125px,1.05fr)_85px] items-center gap-3 data-grid-columns';
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#0b0b0b]" tabIndex={0} aria-label="Scrollable market table">
      <table className="w-full min-w-[1020px] border-collapse text-left">
        <thead className="sticky top-0 z-[1] border-b border-white/[0.07] bg-[#101010]">
          <tr className={grid}>
            <th scope="col" className="px-1 py-3"><span className="sr-only">Star</span></th>
            {SORT_COLUMNS.map(({ key, label }) => {
              const active = sort.key === key;
              const SortIcon = active ? sort.direction === 'desc' ? ArrowDown : ArrowUp : ArrowUpDown;
              return (
                <th key={key} scope="col" aria-sort={active ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'} className="py-3 pr-2 text-xs font-medium text-text-dim">
                  <button type="button" onClick={() => onSort(key)} aria-label={`Sort by ${label}${active ? `, currently ${sort.direction === 'asc' ? 'ascending' : 'descending'}` : ''}`}
                    className={clsx('inline-flex min-h-9 items-center gap-1 rounded-md text-left hover:text-white focus-ring', active && 'text-white')}>
                    {label}<SortIcon size={12} aria-hidden="true" />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {markets.map((market) => {
            const knownChange = hasKnownChange(market);
            const apr = fundingAprPercent(market);
            const selected = market.id === selectedId;
            const ticker = hasTicker(market);
            return (
              <tr key={market.id} data-market-row={market.id} tabIndex={0} aria-selected={selected}
                onClick={() => onSelect(market)} onDoubleClick={() => onOpen(market)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); onOpen(market); } }}
                className={clsx(grid, 'group cursor-pointer border-b border-white/[0.055] text-sm outline-none transition-colors last:border-b-0 hover:bg-[#121212] focus-visible:bg-[#121212] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand', selected && 'bg-[#131313] shadow-[inset_2px_0_0_#c6f432]')}>
                <td className="px-1 py-1"><StarControl market={market} compact /></td>
                <td className="min-w-0 py-3 pr-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <MarketIcon market={market} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-white">{market.displaySymbol ?? market.symbol}</span>
                        <span className="rounded bg-white/[0.05] px-1 py-0.5 text-[11px] text-text-dim">{market.maxLeverage}×</span>
                      </div>
                      <div className="truncate text-xs text-text-dim">{market.name} · {marketClassLabel(market)}</div>
                    </div>
                  </div>
                </td>
                <td className="py-3 pr-2 font-data text-xs tabular-nums text-white">{ticker ? fmtPrice(market.markPrice, market.priceDecimals) : '—'}</td>
                <td className="py-3 pr-2">
                  <span className={clsx('rounded-md px-2 py-1 font-data text-xs tabular-nums', !knownChange ? 'text-text-dim' : market.change24h >= 0 ? 'bg-green/[0.1] text-green' : 'bg-red/[0.1] text-red')}>{formatChange(market)}</span>
                </td>
                <td className="py-3 pr-2">
                  <div className="font-data text-xs tabular-nums text-white">{ticker ? fmtFundingRate(market.fundingRate) : '—'} <span className="font-sans text-[11px] text-text-dim">/{fundingIntervalLabel(market)}</span></div>
                  <div className="mt-1 text-[12px] text-text-dim">{apr == null ? '—' : `${apr > 0 ? '+' : ''}${apr.toFixed(2)}% APR`}</div>
                </td>
                <td className="py-3 pr-2 font-data text-xs tabular-nums text-white">{ticker ? fmtUsd(openInterestNotional(market.openInterest, market.markPrice)) : '—'}</td>
                <td className="py-3 pr-2">
                  <div className="font-data text-xs tabular-nums text-white">{ticker && hasKnownVolume(market) ? fmtUsd(market.volume24h) : '—'}</div>
                  {ticker && hasKnownVolume(market) && maxVolume > 0 && <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.05]"><div className="h-full rounded-full bg-brand/70" style={{ width: `${Math.max(1, market.volume24h / maxVolume * 100)}%` }} /></div>}
                </td>
                <td className="py-3 pr-3 text-right font-data text-xs tabular-nums text-text-muted">{market.maxLeverage}×</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | null }) {
  return <div className="flex min-w-0 items-baseline justify-between gap-3 border-b border-white/[0.055] py-2 last:border-0">
    <dt className="truncate text-xs text-text-dim">{label}</dt><dd className="truncate text-right font-data text-xs tabular-nums text-white">{value ?? '—'}</dd>
  </div>;
}

function SelectedMarketPanel({ market, onOpen, onSide }: {
  market: Market | undefined; onOpen: (market: Market) => void; onSide: (market: Market, side: 'buy' | 'sell') => void;
}) {
  const [candles, setCandles] = useState<Candle[]>([]);
  const [candleState, setCandleState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [reload, setReload] = useState(0);
  const cache = useRef(new Map<string, Candle[]>());
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const marketId = market?.id;
    if (!marketId) {
      setCandles([]);
      setCandleState('idle');
      return;
    }
    const cached = cache.current.get(marketId);
    if (cached) {
      setCandles(cached);
      setCandleState('ready');
      return;
    }
    let current = true;
    setCandles([]);
    setCandleState('loading');
    void api.getCandles(marketId, '1h').then((data) => {
      if (!current) return;
      const history = data.filter((candle) => Number.isFinite(candle.close) && candle.close > 0).slice(-168);
      cache.current.set(marketId, history);
      setCandles(history);
      setCandleState('ready');
    }).catch(() => {
      if (!current) return;
      setCandleState('error');
    });
    return () => { current = false; };
  }, [market?.id, reload]);

  if (!market) return (
    <aside className="rounded-2xl border border-white/[0.08] bg-[#0b0b0b] p-5" aria-label="Selected market details">
      <div className="text-sm font-semibold text-white">Market details</div>
      <p className="mt-2 text-xs leading-5 text-text-muted">Select a market to view its contract details and seven-day price history.</p>
    </aside>
  );

  const points = chartPoints(candles.map((candle) => candle.close));
  const fundingCountdown = nextFundingCountdown(market.nextFundingTime, now);
  const apr = fundingAprPercent(market);
  return (
    <aside className="rounded-2xl border border-white/[0.08] bg-[#0b0b0b] p-4 sm:p-5 lg:sticky lg:top-24" aria-label={`${market.displaySymbol ?? market.symbol} market details`}>
      <div className="flex items-center gap-3">
        <MarketIcon market={market} size="md" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-white">{market.displaySymbol ?? market.symbol}</h2>
          <p className="truncate text-xs text-text-dim">{market.name} · {marketClassLabel(market)}</p>
        </div>
        <StarControl market={market} />
      </div>
      <div className="mt-5 flex items-end justify-between gap-3">
        <div className="font-data text-2xl font-medium tabular-nums tracking-tight text-white">{hasTicker(market) ? fmtPrice(market.markPrice, market.priceDecimals) : '—'}</div>
        <div className={clsx('font-data text-xs tabular-nums', !hasKnownChange(market) ? 'text-text-dim' : market.change24h >= 0 ? 'text-green' : 'text-red')}>{formatChange(market)}</div>
      </div>
      <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.06] bg-black/20 p-2" aria-label="Seven-day hourly price history">
        {candleState === 'loading' ? <Skeleton className="h-[92px] w-full" /> : candleState === 'error' ? (
          <div className="flex h-[92px] items-center justify-center gap-2 text-xs text-text-muted">
            Price history unavailable.
            <button type="button" onClick={() => setReload((value) => value + 1)} className="underline underline-offset-2 hover:text-white focus-ring">Retry</button>
          </div>
        ) : points ? (
          <svg viewBox="0 0 320 92" className="h-[92px] w-full" role="img" aria-label="Seven-day hourly price chart">
            <defs><linearGradient id="markets-v3-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#c6f432" stopOpacity=".22" /><stop offset="100%" stopColor="#c6f432" stopOpacity="0" /></linearGradient></defs>
            <polygon points={`0,92 ${points} 320,92`} fill="url(#markets-v3-area)" />
            <polyline points={points} fill="none" stroke="#c6f432" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
          </svg>
        ) : <div className="flex h-[92px] items-center justify-center text-xs text-text-dim">Seven-day history unavailable.</div>}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-5">
        <dl>
          <Stat label="Mark" value={hasTicker(market) ? fmtPrice(market.markPrice, market.priceDecimals) : null} />
          <Stat label="Index" value={hasTicker(market) ? fmtPrice(market.indexPrice, market.priceDecimals) : null} />
          <Stat label="Funding / interval" value={hasTicker(market) ? `${fmtFundingRate(market.fundingRate)} · ${fundingIntervalLabel(market)}` : null} />
          <Stat label="Funding APR" value={apr == null ? null : `${apr > 0 ? '+' : ''}${apr.toFixed(2)}%`} />
          <Stat label="Next funding" value={fundingCountdown} />
        </dl>
        <dl>
          <Stat label="24h volume" value={hasTicker(market) && hasKnownVolume(market) ? fmtUsd(market.volume24h) : null} />
          <Stat label="Open interest" value={hasTicker(market) ? fmtUsd(openInterestNotional(market.openInterest, market.markPrice)) : null} />
          <Stat label="Max leverage" value={`${market.maxLeverage}×`} />
          <Stat label="Initial margin at max" value={market.initialMarginPct > 0 ? `${(market.initialMarginPct * 100).toFixed(2)}%` : null} />
          <Stat label="Maintenance margin" value={`${(market.maintenanceMarginPct * 100).toFixed(2)}%`} />
          <Stat label="Tick size" value={fmtPrice(market.tickSize, market.priceDecimals)} />
          <Stat label="Minimum order" value={market.minNotional != null && market.minNotional > 0 ? fmtUsd(market.minNotional) : `${market.minOrderSize} units`} />
        </dl>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onSide(market, 'buy')} className="min-h-11 rounded-[var(--radius-control)] bg-green px-3 text-sm font-semibold text-[#00170a] transition-colors hover:brightness-110 focus-ring">Long {market.displaySymbol ?? market.symbol}</button>
        <button type="button" onClick={() => onSide(market, 'sell')} className="min-h-11 rounded-[var(--radius-control)] bg-red px-3 text-sm font-semibold text-[#1f0102] transition-colors hover:brightness-110 focus-ring">Short {market.displaySymbol ?? market.symbol}</button>
      </div>
      <button type="button" onClick={() => onOpen(market)} className="mt-2 flex min-h-11 w-full items-center justify-center gap-1 rounded-[var(--radius-control)] border border-white/[0.1] text-sm font-medium text-text-muted transition-colors hover:bg-white/[0.035] hover:text-white focus-ring">
        Open in terminal <ChevronRight size={15} aria-hidden="true" />
      </button>
      <p className="mt-3 text-center text-xs text-text-dim">Buttons open the order ticket; no order is submitted here.</p>
    </aside>
  );
}

export function MarketsV3({ directory, initialMarkets = [] }: { directory?: ReactNode; initialMarkets?: Market[] }) {
  const router = useRouter();
  const liveMarkets = useStableMarkets(1200);
  // Keep the server-rendered table populated until the live store hydrates.
  // This avoids replacing a full market list with loading state during hydration.
  const markets = liveMarkets.length > 0 ? liveMarkets : initialMarkets;
  const feedMode = useFeedStatus((state) => state.mode);
  const setOrderPrefill = useStore((state) => state.setOrderPrefill);
  const starredIds = useWatchlist((state) => state.ids);
  const hydrateWatchlist = useWatchlist((state) => state.hydrate);
  const [category, setCategory] = useState<MarketCategory>('all');
  const [chip, setChip] = useState<MarketChip | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<MarketSort>({ key: 'volume', direction: 'desc' });
  const [view, setView] = useState<View>('heatmap');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const loaded = markets.length > 0 || feedMode === 'offline';
  const unavailable = markets.length === 0 && feedMode === 'offline';
  const loading = markets.length === 0 && !unavailable;
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { hydrateWatchlist(); }, [hydrateWatchlist]);

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: markets.length, starred: markets.filter((market) => starredIds.includes(market.id)).length, pre_ipo: markets.filter((market) => market.venueCategory === 'pre_ipo').length };
    for (const market of markets) result[market.assetClass] = (result[market.assetClass] ?? 0) + 1;
    return result;
  }, [markets, starredIds]);
  const filtered = useMemo(() => filterMarkets(markets, { category, chip, query, starredIds }), [markets, category, chip, query, starredIds]);
  const rows = useMemo(() => sortMarkets(filtered, sort), [filtered, sort]);
  const overview = useMemo(() => computeMarketOverview(markets), [markets]);
  const movers = useMemo(() => computeMarketMovers(markets), [markets]);
  const selected = markets.find((market) => market.id === selectedId) ?? rows[0];

  useEffect(() => {
    if (!selectedId && rows[0]) setSelectedId(rows[0].id);
  }, [selectedId, rows]);

  const selectMarket = useCallback((market: Market) => setSelectedId(market.id), []);
  const openMarket = useCallback((market: Market) => {
    router.push(`/trade/${market.id}`);
  }, [router]);
  const openSide = useCallback((market: Market, side: 'buy' | 'sell') => {
    setOrderPrefill({ price: market.markPrice, side });
    router.push(`/trade/${market.id}`);
  }, [router, setOrderPrefill]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      const editable = target instanceof HTMLElement && (
        ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(target.tagName) || target.isContentEditable
      );
      if (!editable && event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (editable) {
        if (event.key === 'Escape' && target instanceof HTMLElement) target.blur();
        return;
      }
      if (!rows.length) return;
      const currentIndex = rows.findIndex((market) => market.id === selected?.id);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const next = rows[Math.max(0, Math.min(rows.length - 1, (currentIndex < 0 ? 0 : currentIndex) + direction))];
        setSelectedId(next.id);
        Array.from(document.querySelectorAll<HTMLElement>('[data-market-row]'))
          .find((row) => row.dataset.marketRow === next.id)?.scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter' && selected) {
        event.preventDefault();
        openMarket(selected);
      } else if ((event.key === 's' || event.key === 'S') && selected) {
        useWatchlist.getState().toggle(selected.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openMarket, rows, selected]);

  const clearFilters = () => { setCategory('all'); setChip(null); setQuery(''); };
  const chipLabel = chip ? CHIPS.find((item) => item.id === chip)?.label : null;

  return (
    <div className="mx-auto max-w-[1560px] overflow-x-clip px-4 pb-0 pt-4 sm:px-6 sm:pt-6 md:pb-10 lg:px-8">
      <PriceStrip markets={markets} onSelect={selectMarket} />
      <main className="flex flex-col gap-5 pt-6 sm:pt-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <h1 className="text-3xl font-semibold tracking-[-0.04em] text-white sm:text-4xl">Markets</h1>
              <Midnight />
            </div>
            <p className="mt-2 text-sm leading-6 text-text-muted">Perpetual markets across crypto, stocks, indices and commodities.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FeedStatusPill />
            <span className="inline-flex min-h-8 items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-3 text-xs text-text-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-brand" />Polymarket Perps
            </span>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" aria-label="Market overview">
          <MetricCard label="Listed markets" value={markets.length ? String(markets.length) : null} note={unavailable ? 'Instrument feed unavailable' : 'Active instruments'} loading={loading} icon={Layers3} />
          <MetricCard label="24h volume" value={overview.totalVolume == null ? null : fmtUsd(overview.totalVolume)} note={unavailable ? 'Venue data unavailable' : `${overview.volumeCoverage} of ${overview.available.length} markets report volume`} loading={loading} icon={BarChart3} />
          <MetricCard label="Open interest" value={overview.totalOpenInterest == null ? null : fmtUsd(overview.totalOpenInterest)} note={unavailable ? 'Venue data unavailable' : 'Current notional'} loading={loading} icon={Layers3} />
          <MetricCard label="OI-weighted funding" value={overview.oiWeightedFundingApr == null ? null : `${overview.oiWeightedFundingApr > 0 ? '+' : ''}${overview.oiWeightedFundingApr.toFixed(2)}% APR`} note={unavailable ? 'Venue data unavailable' : 'Annualized using each interval'} loading={loading} icon={TrendingUp} />
          <MetricCard label="Market breadth" value={overview.changeCoverage ? `${overview.advancing} up · ${overview.declining} down` : null} note={unavailable ? 'Venue data unavailable' : `${overview.changeCoverage} with known 24h change`} loading={loading} icon={ArrowUpRight} />
        </section>

        <section className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Market movers">
          <MoverCard title="Top gainers · 24h" markets={movers.gainers} metric="change" />
          <MoverCard title="Top losers · 24h" markets={movers.losers} metric="change" />
          <MoverCard title="Highest funding · absolute APR" markets={movers.funding} metric="funding" />
        </section>

        <section aria-label="Browse markets" className="min-w-0">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-white">Browse markets</h2>
              <p className="mt-1 text-xs text-text-muted">Select a market for contract details. Open it in the terminal to trade.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden text-xs text-text-dim sm:inline">{unavailable ? 'Feed unavailable' : `${rows.length} of ${markets.length}`}</span>
              <div className="flex rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.025] p-1" role="group" aria-label="Market view">
                {(['table', 'heatmap'] as View[]).map((mode) => (
                  <button key={mode} type="button" aria-pressed={view === mode} onClick={() => setView(mode)}
                    className={clsx('min-h-8 rounded-[calc(var(--radius-control)-4px)] px-3 text-xs font-medium capitalize transition-colors focus-ring', view === mode ? 'bg-white/[0.1] text-white' : 'text-text-dim hover:text-white')}>{mode}</button>
                ))}
              </div>
            </div>
          </div>

          <div className="mb-3 rounded-2xl border border-white/[0.07] bg-[#0b0b0b] p-3 sm:p-4">
            <div className="flex flex-col gap-3">
              <div className="-mx-3 overflow-x-auto px-3 scrollbar-none sm:-mx-4 sm:px-4">
                <Tabs label="Market category" active={category} onChange={(id) => setCategory(id as MarketCategory)} size="sm"
                  tabs={CATEGORIES.filter((item) => !['pre_ipo', 'other'].includes(item.id) || counts[item.id] > 0).map((item) => ({ id: item.id, label: `${item.label}${counts[item.id] == null || !loaded ? '' : ` · ${counts[item.id]}`}` }))} />
              </div>
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">Search markets by name or ticker</span>
                  <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-dim" />
                  <input ref={searchRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search markets · press /"
                    className="h-11 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.025] pl-9 pr-3 text-sm text-white placeholder:text-text-dim focus:border-brand/50 focus:outline-none focus:ring-4 focus:ring-brand/[0.08]" />
                </label>
                <label className="sm:hidden">
                  <span className="sr-only">Sort markets</span>
                  <select value={`${sort.key}:${sort.direction}`} onChange={(event) => {
                    const [key, direction] = event.target.value.split(':') as [MarketSortKey, 'asc' | 'desc'];
                    setSort({ key, direction });
                  }} className="h-11 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-[#101010] px-3 text-sm text-white focus-ring">
                    {SORT_COLUMNS.map(({ key, label }) => (
                      <optgroup key={key} label={label}>
                        <option value={`${key}:asc`}>{label} · ascending</option>
                        <option value={`${key}:desc`}>{label} · descending</option>
                      </optgroup>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex min-w-0 items-center gap-2 overflow-x-auto scrollbar-none" aria-label="Quick filters">
                <SlidersHorizontal size={14} aria-hidden="true" className="shrink-0 text-text-dim" />
                {CHIPS.map((item) => (
                  <button key={item.id} type="button" title={item.title} aria-pressed={chip === item.id} onClick={() => setChip((current) => current === item.id ? null : item.id)}
                    className={clsx('min-h-8 shrink-0 rounded-full border px-3 text-xs transition-colors focus-ring', chip === item.id ? 'border-brand/40 bg-brand/[0.09] text-white' : 'border-white/[0.08] bg-white/[0.02] text-text-muted hover:text-white')}>{item.label}</button>
                ))}
                {(chip || category !== 'all' || query) && <button type="button" onClick={clearFilters} className="min-h-8 shrink-0 px-2 text-xs text-text-muted underline underline-offset-2 hover:text-white focus-ring">Clear all</button>}
                <span className="ml-auto hidden shrink-0 text-xs text-text-dim sm:inline" role="status" aria-live="polite">{unavailable ? 'Market data unavailable' : `${rows.length} results${chipLabel ? ` · ${chipLabel}` : ''}`}</span>
              </div>
            </div>
          </div>

          <div className="mb-2 flex items-center justify-between gap-3 text-xs text-text-dim sm:hidden">
            <span>{unavailable ? 'Feed unavailable' : `${rows.length} results`}</span><span>Swipe table for more columns</span>
          </div>
          <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start">
            <div className="min-w-0 flex-[999_1_720px]">
              {view === 'table'
                ? <MarketTable markets={rows} selectedId={selected?.id ?? null} sort={sort} onSort={(key) => setSort((current) => nextMarketSort(current, key))} onSelect={selectMarket} onOpen={openMarket} loading={loading} unavailable={unavailable} />
                : <MarketHeatmap markets={rows} selectedId={selected?.id ?? null} onSelect={selectMarket} loading={loading} unavailable={unavailable} />}
            </div>
            <div className="min-w-0 flex-[1_1_340px] lg:max-w-[380px]">
              <SelectedMarketPanel market={selected} onOpen={openMarket} onSide={openSide} />
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-text-dim">Funding is shown per market interval; APR annualizes that rate using the interval reported by Polymarket. Missing venue data is shown as unavailable.</p>
        </section>
        {directory}
      </main>
    </div>
  );
}
