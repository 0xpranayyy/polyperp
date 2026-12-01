'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import clsx from 'clsx';
import { Download, Percent, Receipt, RefreshCw, Search } from 'lucide-react';
import type { Fill, FundingPayment, Market } from '@polyperp/shared';
import { FUNDING_RANGES, summarizeFunding, type FundingRange } from '@/lib/funding-history';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { getFeatureFlags } from '@/lib/feature-flags';
import { fmtPrice } from '@/lib/format-market';
import { dayLabel, signedUsdPrecise, usd } from '@/lib/format-account';
import { useAccountData } from '@/hooks/use-account-data';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { AccountPageGate } from '@/components/account-page-gate';
import { Button, Card, EmptyState, PageHeader, Skeleton, Tabs } from '@/components/ui';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { TradeJournal } from '@/components/account/trade-journal';
import { AccountActivityTabs } from '@/components/account/account-activity-tabs';

const PAGE = 100;
type SideFilter = 'all' | 'buy' | 'sell';

function feeUsd(value: number | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
}

function groupByDay<T extends { timestamp: string }>(rows: T[]): { day: string; rows: T[] }[] {
  const out: { day: string; rows: T[] }[] = [];
  for (const r of rows) {
    const day = dayLabel(r.timestamp);
    const last = out[out.length - 1];
    if (last?.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}

export default function HistoryPage() {
  const account = useAccountData();
  const searchParams = useSearchParams();
  // Debounced: live ticks must not re-render a long history list.
  const markets = useStableMarkets(5_000);
  const [tab, setTab] = useState<'fills' | 'funding' | 'journal'>('fills');
  useEffect(() => {
    setTab(searchParams.get('tab') === 'funding' ? 'funding' : 'fills');
  }, [searchParams]);
  const [fills, setFills] = useState<Fill[]>([]);
  const [funding, setFunding] = useState<FundingPayment[]>([]);
  const [fundingRange, setFundingRange] = useState<FundingRange>('30d');
  const [fundingTruncated, setFundingTruncated] = useState(false);
  const [fundingLoading, setFundingLoading] = useState(true);
  const fundingDays = FUNDING_RANGES.find((r) => r.id === fundingRange)!.days;
  const [historyLoading, setHistoryLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [side, setSide] = useState<SideFilter>('all');
  const [market, setMarket] = useState('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const flags = getFeatureFlags();
  const bySymbol = useMemo(() => new Map<string, Market>(markets.map((m) => [m.id, m])), [markets]);
  const symbol = useCallback((id: string) => bySymbol.get(id)?.symbol ?? `Market ${id}`, [bySymbol]);

  // The fallback reads the latest polled fills without making them an effect
  // dependency: depending on `account.fills` (a new array every poll) refetched
  // the whole history on every poll.
  const fallbackFills = useRef(account.fills);
  fallbackFills.current = account.fills;

  const load = useCallback(async () => {
    if (!account.token || !account.canTrade) return;
    try {
      setFills(await api.getFills(account.token));
    } catch {
      setFills(fallbackFills.current);
    }
  }, [account.token, account.canTrade]);

  const loadFunding = useCallback(async () => {
    if (!account.token || !account.canTrade) return;
    setFundingLoading(true);
    try {
      const r = await api.getFundingPayments(account.token, fundingDays);
      setFunding(r.payments);
      setFundingTruncated(r.truncated);
    } catch {
      setFunding([]);
      setFundingTruncated(false);
    } finally {
      setFundingLoading(false);
    }
  }, [account.token, account.canTrade, fundingDays]);

  useEffect(() => { void loadFunding(); }, [loadFunding]);

  useEffect(() => {
    if (!account.token || !account.canTrade) return;
    setHistoryLoading(true);
    void load().finally(() => setHistoryLoading(false));
  }, [account.token, account.canTrade, load]);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), loadFunding()]);
    setRefreshing(false);
  };

  useEffect(() => { setLimit(PAGE); }, [tab, side, market, query]);

  const q = query.trim().toLowerCase();
  const filteredFills = fills.filter((f) =>
    (side === 'all' || f.side === side)
    && (market === 'all' || f.marketId === market)
    && (!q || symbol(f.marketId).toLowerCase().includes(q)));
  const filteredFunding = funding.filter((p) =>
    (market === 'all' || p.marketId === market)
    && (!q || symbol(p.marketId).toLowerCase().includes(q)));

  const summary = {
    fills: filteredFills.length,
    volume: filteredFills.reduce((s, f) => s + Math.abs(f.size * f.price), 0),
    fees: filteredFills.reduce((s, f) => s + (f.totalFee ?? f.fee ?? 0), 0),
    funding: filteredFunding.reduce((s, p) => s + p.amount, 0),
  };
  const fundingSummary = summarizeFunding(filteredFunding);
  const fundingRangeLabel = FUNDING_RANGES.find((r) => r.id === fundingRange)!.label;
  const marketOptions = useMemo(() => {
    const ids = new Set([...fills.map((f) => f.marketId), ...funding.map((p) => p.marketId)]);
    return [...ids].map((id) => ({ id, label: symbol(id) })).sort((a, b) => a.label.localeCompare(b.label));
  }, [fills, funding, symbol]);

  const exportCurrent = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (tab === 'fills') {
      downloadCsv(
        `perpsx-fills-${stamp}.csv`,
        ['id', 'market', 'side', 'size', 'price', 'polymarket_fee', 'perpsx_builder_fee', 'total_fee', 'maker', 'timestamp'],
        filteredFills.map((f) => [f.id, symbol(f.marketId), f.side, f.size, f.price, f.fee, f.builderFee ?? 0, f.totalFee ?? f.fee, f.isMaker, f.timestamp]),
      );
    } else {
      downloadCsv(
        `perpsx-funding-${stamp}.csv`,
        ['id', 'market', 'direction', 'position_side', 'position_size', 'rate', 'amount_usd', 'asset', 'timestamp'],
        filteredFunding.map((p) => [p.id, symbol(p.marketId), p.direction ?? '', p.size == null ? '' : p.size >= 0 ? 'long' : 'short', p.size == null ? '' : Math.abs(p.size), p.rate, p.amount, p.asset ?? '', p.timestamp]),
      );
    }
  };

  const filtersActive = side !== 'all' || market !== 'all' || q !== '';
  const rows = tab === 'fills' ? filteredFills : filteredFunding;

  const fundingHeader = (
            <div className="border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
                <p className="text-xs text-text-dim">Positive rates mean longs pay shorts. Paid or received is worked out from the rate and your position side.</p>
                <Tabs size="sm" label="Funding range" tabs={FUNDING_RANGES.map((r) => ({ id: r.id, label: r.label }))} active={fundingRange} onChange={(id) => setFundingRange(id as FundingRange)} />
              </div>
              <dl className="mt-3 grid grid-cols-2 border-t border-border sm:grid-cols-4 [&>div]:border-border [&>div]:px-4 [&>div]:py-3 max-sm:[&>div:nth-child(-n+2)]:border-b max-sm:[&>div:nth-child(odd)]:border-r sm:[&>div:not(:last-child)]:border-r">
                {[
                  { label: 'Paid', value: fundingLoading ? null : `$${fundingSummary.paid.toFixed(2)}`, tone: fundingSummary.paid > 0 ? 'text-red' : '' },
                  { label: 'Received', value: fundingLoading ? null : `$${fundingSummary.received.toFixed(2)}`, tone: fundingSummary.received > 0 ? 'text-green' : '' },
                  { label: 'Net', value: fundingLoading ? null : signedUsdPrecise(fundingSummary.net), tone: fundingSummary.net > 0 ? 'text-green' : fundingSummary.net < 0 ? 'text-red' : '' },
                  { label: 'Payments', value: fundingLoading ? null : fundingSummary.count.toLocaleString(), tone: '' },
                ].map((st) => (
                  <div key={st.label}>
                    <dt className="text-xs text-text-muted">{st.label}, {fundingRangeLabel}</dt>
                    <dd className={clsx('mt-1 font-data text-base font-semibold tabular-nums', st.tone)}>{st.value ?? <Skeleton className="h-5 w-16" />}</dd>
                  </div>
                ))}
              </dl>
              {fundingTruncated && (
                <p className="border-t border-border px-4 py-2 text-xs text-amber-300">This range has more payments than PerpsX loads at once, so these totals cover only the newest {funding.length.toLocaleString()}. Choose a shorter range for complete totals.</p>
              )}
              {!fundingLoading && fundingSummary.byMarket.length > 1 && (
                <div className="border-t border-border px-4 py-3">
                  <p className="mb-2 text-xs text-text-muted">By market</p>
                  <ul className="space-y-1.5">
                    {fundingSummary.byMarket.slice(0, 6).map((m) => (
                      <li key={m.marketId} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 text-sm">
                        <span className="truncate">{symbol(m.marketId)} <span className="text-xs text-text-dim">· {m.count}</span></span>
                        <span className="hidden font-data text-xs tabular-nums text-text-dim sm:block">paid ${m.paid.toFixed(2)} · received ${m.received.toFixed(2)}</span>
                        <span className={clsx('font-data tabular-nums', m.net > 0 ? 'text-green' : m.net < 0 ? 'text-red' : 'text-text-muted')}>{signedUsdPrecise(m.net)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
  );

  return (
    <AccountPageGate state={account} connectTitle="Connect to see your history" connectDescription="Your fills, funding payments and trade journal.">
      <div className="max-w-[1100px] mx-auto px-4 pt-5 sm:pt-8 pb-0 md:pb-8 animate-fade-in">
        <PageHeader
                    title="History"
          description="Every fill and funding payment on your account."
          actions={<>
            <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={refreshing || historyLoading} aria-label="Refresh history">
              <RefreshCw aria-hidden="true" size={14} className={clsx(refreshing && 'animate-spin')} />Refresh
            </Button>
            {flags.csvExport && !historyLoading && tab !== 'journal' && (
              <Button variant="secondary" size="sm" onClick={exportCurrent} disabled={rows.length === 0}>
                <Download aria-hidden="true" size={14} />Export CSV
              </Button>
            )}
          </>}
        />

        <AccountActivityTabs active={tab === 'funding' ? 'funding' : 'history'} />

        {/* Summary of whatever the filters currently show. */}
        <Card padding={false} className="mb-4">
          <dl className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y divide-white/[0.06] sm:divide-y-0">
            {[
              { label: 'Fills', value: historyLoading ? null : summary.fills.toLocaleString() },
              { label: 'Volume', value: historyLoading ? null : usd(summary.volume) },
              { label: 'Total fees paid', value: historyLoading ? null : usd(summary.fees) },
              { label: `Net funding, ${fundingRangeLabel}`, value: fundingLoading ? null : signedUsdPrecise(summary.funding), tone: summary.funding > 0 ? 'text-green' : summary.funding < 0 ? 'text-red' : '' },
            ].map(({ label, value, tone }) => (
              <div key={label} className="px-4 py-3.5">
                <dt className="text-xs text-text-muted">{label}</dt>
                <dd className={clsx('mt-1 font-data text-base font-semibold tabular-nums', tone)}>
                  {value ?? <Skeleton className="mt-1 h-5 w-20" />}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <Tabs
            label="History type"
            tabs={[
              { id: 'fills', label: `Fills · ${fills.length}` },
              { id: 'funding', label: `Funding · ${funding.length}` },
              { id: 'journal', label: 'Journal' },
            ]}
            active={tab}
            onChange={(id) => setTab(id as 'fills' | 'funding' | 'journal')}
          />
          {tab !== 'journal' && <div className="flex flex-wrap items-center gap-2">
            {tab === 'fills' && (
              <Tabs size="sm" label="Side" active={side} onChange={(id) => setSide(id as SideFilter)}
                tabs={[{ id: 'all', label: 'All' }, { id: 'buy', label: 'Long' }, { id: 'sell', label: 'Short' }]} />
            )}
            <label className="relative">
              <span className="sr-only">Filter by market</span>
              <select value={market} onChange={(e) => setMarket(e.target.value)}
                className="h-9 appearance-none rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] pl-3 pr-8 text-xs text-white focus:border-brand/50 focus:outline-none">
                <option value="all">All markets</option>
                {marketOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-text-dim">▾</span>
            </label>
            <label className="relative">
              <span className="sr-only">Search by market</span>
              <Search aria-hidden="true" size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-dim" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search"
                className="h-9 w-36 rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] pl-8 pr-3 text-xs text-white placeholder:text-text-dim focus:border-brand/50 focus:outline-none" />
            </label>
            {filtersActive && (
              <Button variant="ghost" size="sm" onClick={() => { setSide('all'); setMarket('all'); setQuery(''); }}>Clear</Button>
            )}
          </div>}
        </div>

        {tab === 'journal' && account.token ? <TradeJournal token={account.token} markets={bySymbol} /> : (
        <Card padding={false} className="overflow-hidden">
          {tab === 'funding' && fundingHeader}
          {(tab === 'funding' ? fundingLoading : historyLoading) ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : rows.length === 0 ? (
            filtersActive
              ? <EmptyState icon={Search} title="Nothing matches these filters" description="Try another market or clear the filters."
                action={<Button variant="secondary" size="sm" onClick={() => { setSide('all'); setMarket('all'); setQuery(''); }}>Clear filters</Button>} />
              : tab === 'fills'
                ? <EmptyState icon={Receipt} title="No fills yet" description="Your executions appear here after your first order fills."
                  action={<Button asChild size="sm"><Link href={DEFAULT_TRADE_HREF}>Open The Terminal</Link></Button>} />
                : <EmptyState icon={Percent} title={`No funding payments in the last ${fundingDays} days`} description="Funding is paid or received while you hold an open position. Try a longer range." />
          ) : tab === 'fills' ? (
            <>
              <div className="hidden md:grid md:grid-cols-[1.25fr_0.65fr_0.8fr_0.8fr_0.9fr_0.8fr_0.8fr_0.8fr_0.7fr_0.85fr] gap-3 data-grid-columns border-b border-border bg-white/[0.015] px-4 py-2.5 text-xs text-text-muted">
                <span>Market</span><span>Side</span><span className="text-right">Size</span><span className="text-right">Price</span>
                <span className="text-right">Notional</span><span className="text-right">Polymarket fee</span><span className="text-right">PerpsX fee</span><span className="text-right">Total fees</span><span className="text-center">Role</span><span className="text-right">Time</span>
              </div>
              {groupByDay(filteredFills.slice(0, limit)).map((g) => (
                <section key={g.day} aria-label={g.day}>
                  <p className="sticky top-0 z-10 border-b border-border bg-[#0a0a0a]/95 px-4 py-1.5 text-xs text-text-muted backdrop-blur">{g.day}</p>
                  <ul className="divide-y divide-border">
                    {g.rows.map((f) => {
                      const m = bySymbol.get(f.marketId);
                      const long = f.side === 'buy';
                      const sizeText = f.size.toLocaleString(undefined, { maximumFractionDigits: m?.quantityDecimals ?? 4 });
                      const priceText = `$${fmtPrice(f.price, m?.priceDecimals ?? 2)}`;
                      const time = new Date(f.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
                      return (
                        <li key={f.id} className="px-4 py-3 text-sm transition-colors hover:bg-white/[0.02] md:grid md:grid-cols-[1.25fr_0.65fr_0.8fr_0.8fr_0.9fr_0.8fr_0.8fr_0.8fr_0.7fr_0.85fr] md:items-center md:gap-3 history-fills-row">
                          {/* Mobile layout */}
                          <div className="flex items-center justify-between gap-3 md:hidden">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', long ? 'bg-green/10 text-green' : 'bg-red/10 text-red')}>{long ? 'Long' : 'Short'}</span>
                              <span className="truncate font-medium">{symbol(f.marketId)}</span>
                            </div>
                            <span className="text-micro text-text-dim">{time}</span>
                          </div>
                          <p className="mt-1 flex flex-wrap justify-between gap-x-3 gap-y-1 font-data text-xs text-text-muted tabular-nums md:hidden">
                            <span>{sizeText} @ {priceText} · {f.isMaker ? 'Maker' : 'Taker'}</span>
                            <span className="w-full">Fees: Polymarket {feeUsd(f.fee)} · PerpsX {feeUsd(f.builderFee)} · Total {feeUsd(f.totalFee ?? f.fee)}</span>
                          </p>
                          {/* Desktop layout */}
                          <span className="hidden truncate font-medium md:block">{symbol(f.marketId)}</span>
                          <span className="hidden md:block"><span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', long ? 'bg-green/10 text-green' : 'bg-red/10 text-red')}>{long ? 'Long' : 'Short'}</span></span>
                          <span className="hidden text-right font-data tabular-nums md:block">{sizeText}</span>
                          <span className="hidden text-right font-data tabular-nums md:block">{priceText}</span>
                          <span className="hidden text-right font-data tabular-nums text-text-muted md:block">{usd(Math.abs(f.size * f.price))}</span>
                          <span className="hidden text-right font-data tabular-nums text-text-muted md:block">{feeUsd(f.fee)}</span>
                          <span className="hidden text-right font-data tabular-nums text-text-muted md:block">{feeUsd(f.builderFee)}</span>
                          <span className="hidden text-right font-data tabular-nums text-text-muted md:block">{feeUsd(f.totalFee ?? f.fee)}</span>
                          <span className="hidden text-center md:block"><span className="rounded-full border border-white/[0.08] px-2 py-0.5 text-[10px] text-text-muted">{f.isMaker ? 'Maker' : 'Taker'}</span></span>
                          <span className="hidden text-right text-xs text-text-dim md:block" title={new Date(f.timestamp).toLocaleString()}>{time}</span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </>
          ) : (
            <>
            {groupByDay(filteredFunding.slice(0, limit)).map((g) => (
              <section key={g.day} aria-label={g.day}>
                <p className="sticky top-0 z-10 border-b border-border bg-[#0a0a0a]/95 px-4 py-1.5 text-xs text-text-muted backdrop-blur">{g.day}</p>
                <ul className="divide-y divide-border">
                  {g.rows.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-white/[0.02]">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{symbol(p.marketId)}</p>
                          <p className="text-xs text-text-dim">
                            {p.size != null && p.size !== 0 && <>{p.size > 0 ? 'Long' : 'Short'} {Math.abs(p.size)} · </>}
                            Rate {(p.rate * 100).toFixed(4)}% · {new Date(p.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-right">
                        <span className={clsx('block font-data font-medium tabular-nums', p.amount > 0 ? 'text-green' : p.amount < 0 ? 'text-red' : 'text-text-muted')}>
                          {signedUsdPrecise(p.amount)}
                        </span>
                        <span className="block text-[11px] text-text-dim">{p.direction === 'paid' ? 'Paid' : p.direction === 'received' ? 'Received' : '—'}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            </>
          )}
          {!historyLoading && rows.length > limit && (
            <div className="border-t border-border p-3 text-center">
              <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
                Show more · {(rows.length - limit).toLocaleString()} remaining
              </Button>
            </div>
          )}
        </Card>
        )}
      </div>
    </AccountPageGate>
  );
}
