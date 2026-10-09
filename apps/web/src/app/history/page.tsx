'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { Download, Percent, Receipt, RefreshCw, Search } from 'lucide-react';
import type { Fill, FundingPayment, Market } from '@polyperp/shared';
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

const PAGE = 100;
type SideFilter = 'all' | 'buy' | 'sell';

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
  // Debounced: live ticks must not re-render a long history list.
  const markets = useStableMarkets(5_000);
  const [tab, setTab] = useState<'fills' | 'funding'>('fills');
  const [fills, setFills] = useState<Fill[]>([]);
  const [funding, setFunding] = useState<FundingPayment[]>([]);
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
      const { fills: f, funding: fp } = await api.getHistory(account.token);
      setFills(f);
      setFunding(fp);
    } catch {
      setFills(fallbackFills.current);
      setFunding([]);
    }
  }, [account.token, account.canTrade]);

  useEffect(() => {
    if (!account.token || !account.canTrade) return;
    setHistoryLoading(true);
    void load().finally(() => setHistoryLoading(false));
  }, [account.token, account.canTrade, load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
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
    fees: filteredFills.reduce((s, f) => s + (f.fee || 0), 0),
    funding: filteredFunding.reduce((s, p) => s + p.amount, 0),
  };
  const marketOptions = useMemo(() => {
    const ids = new Set([...fills.map((f) => f.marketId), ...funding.map((p) => p.marketId)]);
    return [...ids].map((id) => ({ id, label: symbol(id) })).sort((a, b) => a.label.localeCompare(b.label));
  }, [fills, funding, symbol]);

  const exportCurrent = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (tab === 'fills') {
      downloadCsv(
        `perpsx-fills-${stamp}.csv`,
        ['id', 'market', 'side', 'size', 'price', 'fee', 'maker', 'timestamp'],
        filteredFills.map((f) => [f.id, symbol(f.marketId), f.side, f.size, f.price, f.fee, f.isMaker, f.timestamp]),
      );
    } else {
      downloadCsv(
        `perpsx-funding-${stamp}.csv`,
        ['id', 'market', 'rate', 'amount', 'timestamp'],
        filteredFunding.map((p) => [p.id, symbol(p.marketId), p.rate, p.amount, p.timestamp]),
      );
    }
  };

  const filtersActive = side !== 'all' || market !== 'all' || q !== '';
  const rows = tab === 'fills' ? filteredFills : filteredFunding;

  return (
    <AccountPageGate state={account}>
      <div className="max-w-[1100px] mx-auto px-4 py-8 pb-24 md:pb-8 animate-fade-in">
        <PageHeader
          eyebrow="Account"
          title="History"
          description="Every fill and funding payment on your account."
          actions={<>
            <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={refreshing || historyLoading} aria-label="Refresh history">
              <RefreshCw aria-hidden="true" size={14} className={clsx(refreshing && 'animate-spin')} />Refresh
            </Button>
            {flags.csvExport && !historyLoading && (
              <Button variant="secondary" size="sm" onClick={exportCurrent} disabled={rows.length === 0}>
                <Download aria-hidden="true" size={14} />Export CSV
              </Button>
            )}
          </>}
        />

        {/* Summary of whatever the filters currently show. */}
        <Card padding={false} className="mb-4">
          <dl className="grid grid-cols-2 sm:grid-cols-4 sm:divide-x divide-white/[0.06]">
            {[
              { label: 'Fills', value: historyLoading ? null : summary.fills.toLocaleString() },
              { label: 'Volume', value: historyLoading ? null : usd(summary.volume) },
              { label: 'Fees paid', value: historyLoading ? null : usd(summary.fees) },
              { label: 'Net funding', value: historyLoading ? null : signedUsdPrecise(summary.funding), tone: summary.funding > 0 ? 'text-green' : summary.funding < 0 ? 'text-red' : '' },
            ].map(({ label, value, tone }) => (
              <div key={label} className="px-4 py-3.5">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim">{label}</dt>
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
            ]}
            active={tab}
            onChange={(id) => setTab(id as 'fills' | 'funding')}
          />
          <div className="flex flex-wrap items-center gap-2">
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
          </div>
        </div>

        <Card padding={false} className="overflow-hidden">
          {historyLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : rows.length === 0 ? (
            filtersActive
              ? <EmptyState icon={Search} title="Nothing matches these filters" description="Try another market or clear the filters."
                action={<Button variant="secondary" size="sm" onClick={() => { setSide('all'); setMarket('all'); setQuery(''); }}>Clear filters</Button>} />
              : tab === 'fills'
                ? <EmptyState icon={Receipt} title="No fills yet" description="Your executions appear here after your first order fills."
                  action={<Button asChild size="sm"><Link href={DEFAULT_TRADE_HREF}>Open The Terminal</Link></Button>} />
                : <EmptyState icon={Percent} title="No funding payments yet" description="Funding is paid or received while you hold an open position." />
          ) : tab === 'fills' ? (
            <>
              <div className="hidden md:grid grid-cols-[1.4fr_0.7fr_1fr_1fr_1fr_0.9fr_0.7fr_0.8fr] gap-3 border-b border-border bg-white/[0.015] px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-dim">
                <span>Market</span><span>Side</span><span className="text-right">Size</span><span className="text-right">Price</span>
                <span className="text-right">Notional</span><span className="text-right">Fee</span><span className="text-center">Role</span><span className="text-right">Time</span>
              </div>
              {groupByDay(filteredFills.slice(0, limit)).map((g) => (
                <section key={g.day} aria-label={g.day}>
                  <p className="sticky top-0 z-10 border-b border-border bg-[#0a0a0a]/95 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim backdrop-blur">{g.day}</p>
                  <ul className="divide-y divide-border">
                    {g.rows.map((f) => {
                      const m = bySymbol.get(f.marketId);
                      const long = f.side === 'buy';
                      const sizeText = f.size.toLocaleString(undefined, { maximumFractionDigits: m?.quantityDecimals ?? 4 });
                      const priceText = `$${fmtPrice(f.price, m?.priceDecimals ?? 2)}`;
                      const time = new Date(f.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
                      return (
                        <li key={f.id} className="px-4 py-3 text-sm transition-colors hover:bg-white/[0.02] md:grid md:grid-cols-[1.4fr_0.7fr_1fr_1fr_1fr_0.9fr_0.7fr_0.8fr] md:items-center md:gap-3">
                          {/* Mobile layout */}
                          <div className="flex items-center justify-between gap-3 md:hidden">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', long ? 'bg-green/10 text-green' : 'bg-red/10 text-red')}>{long ? 'Long' : 'Short'}</span>
                              <span className="truncate font-medium">{symbol(f.marketId)}</span>
                            </div>
                            <span className="text-micro text-text-dim">{time}</span>
                          </div>
                          <p className="mt-1 flex justify-between font-data text-xs text-text-muted tabular-nums md:hidden">
                            <span>{sizeText} @ {priceText}</span><span>Fee {usd(f.fee)} · {f.isMaker ? 'Maker' : 'Taker'}</span>
                          </p>
                          {/* Desktop layout */}
                          <span className="hidden truncate font-medium md:block">{symbol(f.marketId)}</span>
                          <span className="hidden md:block"><span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', long ? 'bg-green/10 text-green' : 'bg-red/10 text-red')}>{long ? 'Long' : 'Short'}</span></span>
                          <span className="hidden text-right font-data tabular-nums md:block">{sizeText}</span>
                          <span className="hidden text-right font-data tabular-nums md:block">{priceText}</span>
                          <span className="hidden text-right font-data tabular-nums text-text-muted md:block">{usd(Math.abs(f.size * f.price))}</span>
                          <span className="hidden text-right font-data tabular-nums text-text-muted md:block">{usd(f.fee)}</span>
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
            groupByDay(filteredFunding.slice(0, limit)).map((g) => (
              <section key={g.day} aria-label={g.day}>
                <p className="sticky top-0 z-10 border-b border-border bg-[#0a0a0a]/95 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim backdrop-blur">{g.day}</p>
                <ul className="divide-y divide-border">
                  {g.rows.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-white/[0.02]">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full border',
                          p.amount >= 0 ? 'border-green/25 bg-green/10 text-green' : 'border-red/25 bg-red/10 text-red')}>
                          <Percent aria-hidden="true" size={13} />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium">{symbol(p.marketId)}</p>
                          <p className="text-xs text-text-dim">
                            Rate {(p.rate * 100).toFixed(4)}% · {new Date(p.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                      <span className={clsx('shrink-0 font-data font-medium tabular-nums', p.amount >= 0 ? 'text-green' : 'text-red')}>
                        {signedUsdPrecise(p.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
          {!historyLoading && rows.length > limit && (
            <div className="border-t border-border p-3 text-center">
              <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
                Show more · {(rows.length - limit).toLocaleString()} remaining
              </Button>
            </div>
          )}
        </Card>
      </div>
    </AccountPageGate>
  );
}
